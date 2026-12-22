import '../global.css';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, AppState, Image, Pressable, RefreshControl, ScrollView, StatusBar, Switch, View, type ImageSourcePropType } from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFonts } from 'expo-font';
import { JosefinSans_400Regular, JosefinSans_500Medium, JosefinSans_600SemiBold, JosefinSans_700Bold } from '@expo-google-fonts/josefin-sans';

import { AppPicker, KeywordsEditor, ReminderEditor } from './forms';
import { useColorScheme } from 'react-native';
import { SettingsPanel, Rules, optionsOf, type Options } from './SettingsPanel';
import { Language, translate, useLabel } from './language';
import { ReviewSheet } from './ReviewSheet';
import { LegalFooter } from './LegalFooter';
import { VariableContextProvider } from 'nativewind';
import { PremiumSheet, usePremium } from './PremiumSheet';
import { UpdateCard, usePlayUpdates } from './AppUpdates';
import {
  alerts,
  backendCommand,
  backendHealth,
  type DeviceAction,
  type DeviceState,
  type HistoryEntry,
  type MonitorOptions,
  type ReminderDraft,
  type ReminderItem,
  type WatchedApp,
  type WatchedChat,
} from './native';
import { AppIcon, Button, Card, Empty, Icon, SectionTitle, Sheet, colors, dateLabel, type IconName } from './ui';
import { FontReadyContext, Text, TextInput } from './typography';

type Tab = 'home' | 'history' | 'settings' | 'followUp';
const filters = ['Pending', 'Scheduled', 'Overdue', 'Done'] as const;
type FollowUpFilter = typeof filters[number];
type BackendDiagnostics = {
  requests_total: number;
  errors_total: number;
  max_request_us: number;
  last_error_code: string | null;
  watched_apps: number;
  watched_chats: number;
  followups: number;
  matches: number;
  app_rejections: number;
  chat_rejections: number;
};

function statusOf(item: ReminderItem, now: number): FollowUpFilter {
  if (item.status === 'done' || item.state === 'done') return 'Done';
  if (item.status === 'pending' || item.state === 'pending' || !item.due) return 'Pending';
  return item.state === 'due' || item.due <= now ? 'Overdue' : 'Scheduled';
}

type Editor =
  | { kind: 'premium' }
  | { kind: 'review'; rating: number; comment: string }
  | { kind: 'apps' }
  | { kind: 'keywords' }
  | { kind: 'notification'; entry: HistoryEntry }
  | { kind: 'reminder'; entry?: HistoryEntry; item?: ReminderItem };

const tabs: { id: Tab; label: string; icon: IconName }[] = [
  { id: 'home', label: 'Home', icon: 'home' },
  { id: 'followUp', label: 'Follow Up', icon: 'clock' },
  { id: 'history', label: 'History', icon: 'inbox' },
  { id: 'settings', label: 'Settings', icon: 'settings' },
];

export default function App() {
  const [fontsLoaded, fontError] = useFonts({
    JosefinSans_400Regular,
    JosefinSans_500Medium,
    JosefinSans_600SemiBold,
    JosefinSans_700Bold,
  });
  if (!fontsLoaded && !fontError) {
    return <View className="flex-1 items-center justify-center bg-surface"><ActivityIndicator color={colors.brandDark} /></View>;
  }
  return (
    <FontReadyContext.Provider value={fontsLoaded}>
      <SafeAreaProvider>
        <StatusBar barStyle="dark-content" />
        <Dashboard />
      </SafeAreaProvider>
    </FontReadyContext.Provider>
  );
}

function Dashboard() {
  const premium = usePremium();
  const scheme=useColorScheme();
  const updates = usePlayUpdates();
  const insets = useSafeAreaInsets();
  const [tab, setTab] = useState<Tab>('home');
  const [editor, setEditor] = useState<Editor | null>(null);
  const [state, setState] = useState<DeviceState | null>(null);
  const options=optionsOf(state);
  const dark=options.theme==='dark'||(options.theme==='system'&&scheme==='dark');
  const palette={...premium.palette, ...(dark?{surface:'#111B27',soft:'#244261',dark:'#8CCEFF'}:{}),
    ...(options.wallpaper&&state?.accent?{brand:state.accent}:{})};
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [reminders, setReminders] = useState<ReminderItem[]>([]);
  const [selectedFilter, setSelectedFilter] = useState<FollowUpFilter>('Pending');
  const [now, setNow] = useState(Date.now);
  const visible = reminders.filter(item => statusOf(item, now) === selectedFilter);

  useEffect(() => {
    if (tab !== 'followUp') return;
    const update = () => setNow(Date.now());
    update();
    const timer = setInterval(update, 1000);
    return () => clearInterval(timer);
  }, [tab]);

  const [followUpSheet, setFollowUpSheet] = useState<'menu' | 'rules' | null>(null);
  const [actionReminder, setActionReminder] = useState<ReminderItem | null>(null);
  const [clearing, setClearing] = useState(false);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('');
  const [page, setPage] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [failure, setFailure] = useState('');
  const [notice, setNotice] = useState('');
  const [configuring, setConfiguring] = useState(false);
  const generation = useRef(0);
  const reviewOpened = useRef(false);

  useEffect(() => {
    if (!state?.reviewPending || reviewOpened.current || editor || followUpSheet || actionReminder || configuring || clearing) return;
    reviewOpened.current = true;
    alerts.reviewShown();
    setEditor({ kind: 'review', rating: 0, comment: '' });
  }, [state?.reviewPending, editor, followUpSheet, actionReminder, configuring, clearing]);

  useEffect(() => {
    const timer = setTimeout(() => setFilter(query), 200);
    return () => clearTimeout(timer);
  }, [query]);

  const refresh = useCallback(async () => {
    if (!alerts.supported) return;
    const stamp = ++generation.current;
    try {
      const device = await alerts.state();
      if (device.showReminders) { setSelectedFilter('Overdue'); setTab('followUp'); }
      if (stamp !== generation.current) return;
      setState(device);
      if (device.locked) {
        setHistory([]);setReminders([]);setActionReminder(null);
        setEditor(old=>old?.kind==='notification'||old?.kind==='reminder'?null:old);
        setFailure('');return;
      }
      const [rows, tasks] = await Promise.all([alerts.history(filter, page * 50), alerts.reminders()]);
      if (stamp !== generation.current) return;
      setHistory(rows);
      setReminders(tasks);
      setFailure('');
    } catch (error) {
      if (stamp === generation.current) {
        setFailure(error instanceof Error ? error.message : 'Could not load Priority Alerts.');
      }
    }
  }, [filter, page]);

  useEffect(() => {
    void refresh();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const queueRefresh = () => {
      clearTimeout(timer);
      timer = setTimeout(() => void refresh(), 150);
    };
    const events = alerts.subscribe(queueRefresh);
    const lifecycle = AppState.addEventListener('change', (status) => {
      if (status === 'active') queueRefresh();
      else {
        generation.current++;
        setState(old=>old&&optionsOf(old).lock?{...old,locked:true}:old);
      }
    });
    return () => {
      generation.current++;
      clearTimeout(timer);
      events?.remove();
      lifecycle.remove();
    };
  }, [refresh]);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(''), 4200);
    return () => clearTimeout(timer);
  }, [notice]);

  async function pullToRefresh() {
    setRefreshing(true);
    await refresh();
    setRefreshing(false);
  }

  async function action(run: () => Promise<unknown>, message = '') {
    try {
      const result = await run();
      const delivery = result as { exact?: boolean } | null;
      if (delivery?.exact === false) {
        setNotice('Reminder saved. Android may deliver it late.');
      } else if (message) {
        setNotice(message);
      }
      void refresh();
      return true;
    } catch (error) {
      Alert.alert('Could not complete this action', error instanceof Error ? error.message : 'Please try again.');
      return false;
    }
  }

  const saveOptions = (patch:Partial<Options>)=>action(()=>alerts.options(patch));
  function device(name: DeviceAction, source?: string) {
    if(name==='listenerSettings'&&!state?.access){
      Alert.alert('Notification access',
        'Android can send Priority Alerts sensitive notifications even in the background. We read sender names, messages and conversation details from watched apps to filter alerts, save local History and create Follow Ups. Notification content stays on this device. Revoke access at any time in Android settings.',
        [{text:'Not now',style:'cancel'},{text:'I agree & continue',onPress:()=>void action(()=>alerts.device(name))}]);
      return Promise.resolve(false);
    }
    return action(async () => {
      if (!await alerts.device(name, source ?? null)) throw new Error('The source app is unavailable.');
    });
  }

  async function configure(options: MonitorOptions) {
    if (configuring) return false;
    setConfiguring(true);
    try {
      const saved = await action(() => alerts.configure(options));
      if (saved && options.fullScreen && state?.fullScreenAllowed === false) {
        void device('fullScreenSettings');
      }
      return saved;
    } finally {
      setConfiguring(false);
    }
  }

  function clearHistory() {
    Alert.alert('Clear saved history?', 'Your reminders will stay scheduled.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Clear history',
        style: 'destructive',
        onPress: () => {
          setPage(0);
          void action(() => alerts.clearHistory(), 'History cleared.');
        },
      },
    ]);
  }

  async function clearFollowUps(ids: number[]) {
    setClearing(true);
    let failed = 0;
    try {
      for (const id of ids) {
        try {
          if (!await alerts.deleteReminder(id)) failed++;
        } catch {
          failed++;
        }
      }
      await refresh();
      if (failed) {
        Alert.alert('Clear incomplete', `Could not confirm removal and alarm cancellation for ${failed} of ${ids.length} reminders.`);
      }
    } finally {
      setClearing(false);
    }
  }

  function confirmClearFollowUps() {
    if (clearing || !visible.length) return;
    const ids = visible.map((item) => item.id);
    setFollowUpSheet(null);
    Alert.alert('Clear Follow Up?', `Delete all ${ids.length} items in ${selectedFilter} and cancel their alarms? This cannot be undone.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Clear', style: 'destructive', onPress: () => void clearFollowUps(ids) },
    ]);
  }

  function confirmDeleteReminder(item: ReminderItem) {
    Alert.alert('Delete reminder?', item.title, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => void action(() => alerts.deleteReminder(item.id), 'Reminder deleted.') },
    ]);
  }

  function reminderActions(item: ReminderItem) {
    if (item.state === 'done') {
      confirmDeleteReminder(item);
      return;
    }
    setActionReminder(item);
  }

  function closeEditor() { setEditor(null); }

  return (
    <Language.Provider value={!!state?.roman}>
    <VariableContextProvider value={{
      ...(dark?{'--color-ink':'#F2F7FF','--color-muted':'#B7C8DB','--color-card':'#1B293A',
        '--color-outline':'#394C61','--color-brand-ink':'#E7F4FF',
        '--color-caution':'#FFE5AF','--color-caution-soft':'#493624'}:{}),
      '--color-brand': palette.brand, '--color-brand-soft': palette.soft, '--color-brand-dark': palette.dark,
      '--color-surface': palette.surface, '--color-secondary': dark?'#325677':palette.secondary,
    }}>
    <View className="flex-1 bg-surface" style={{ paddingTop: insets.top, backgroundColor: palette.surface }}>
      <StatusBar barStyle={dark?'light-content':'dark-content'}/>
      <View className="flex-row items-center gap-3 border-b border-outline bg-card px-5 py-3.5">
        <Image source={{ uri: "priority_shield" }} style={{ width: 40, height: 40, borderRadius: 10 }} resizeMode="contain" accessible={false} />
        <Text accessibilityRole="header" numberOfLines={1} adjustsFontSizeToFit className="min-w-0 flex-1 text-xl font-extrabold tracking-tight text-ink">
          {tab === 'home' ? 'Priority Alerts' : translate(!!state?.roman,tabs.find(item=>item.id===tab)?.label??'')}
        </Text>
        {state && !state.locked && tab === 'history' && (history.length > 0 || query || page > 0) ? (
          <Pressable accessibilityRole="button" accessibilityLabel="Clear saved history" onPress={clearHistory} className="size-10 items-center justify-center rounded-xl bg-surface">
            <Icon name="trash-2" size={18} color={colors.muted} />
          </Pressable>
        ) : null}
        {state && !state.locked && tab === 'followUp' ? (
          <Pressable accessibilityRole="button" accessibilityLabel="New reminder" onPress={() => setEditor({ kind: 'reminder' })} className="size-10 items-center justify-center rounded-xl bg-accent">
            <Icon name="plus" size={22} color={colors.brandInk} />
          </Pressable>
        ) : null}
        {!state?.locked && tab === 'followUp' ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Follow Up options"
            accessibilityState={{ expanded: followUpSheet === 'menu' }}
            onPress={() => setFollowUpSheet('menu')}
            className="size-11 items-center justify-center rounded-xl active:bg-surface"
          >
            <Icon name="more-vertical" size={22} color={colors.ink} />
          </Pressable>
        ) : null}
      </View>

      {!state?.locked && tab === 'followUp' && (
        <View className="flex-row gap-2 px-4 pt-3">
          {filters.map(label => {
            const active = selectedFilter === label;
            return (
              <Pressable key={label} accessibilityRole="button" accessibilityState={{ selected: active }}
                onPress={() => setSelectedFilter(label)}
                className={`min-h-11 min-w-0 flex-1 items-center justify-center rounded-full border px-1 ${active ? 'border-secondary bg-secondary' : 'border-outline bg-card'}`}>
                <Text numberOfLines={1} adjustsFontSizeToFit className="text-center text-xs font-bold text-ink">{translate(!!state?.roman,label)}</Text>
              </Pressable>
            );
          })}
        </View>
      )}

      {!alerts.supported ? (
        <View className="flex-1 p-5">
          <Empty icon="smartphone" title="Android build required" detail="Install the Priority Alerts Android build to access notification history and reminders." />
        </View>
      ) : !state ? (
        <View className="flex-1 items-center justify-center gap-3 p-5">
          {failure ? (
            <>
              <Text accessibilityRole="alert" className="text-center text-muted">{failure}</Text>
              <Button label="Retry" onPress={refresh} />
            </>
          ) : <ActivityIndicator color={colors.brandDark} accessibilityLabel="Loading Priority Alerts" />}
        </View>
      ) : state.locked && (tab==='followUp'||tab==='history') ? (
        <View className="flex-1 justify-center gap-4 px-6">
          <Empty icon="lock" title="Saved messages are locked" detail="Use your Android screen lock to view History and Follow Ups."/>
          <Button label="Unlock" icon="unlock" onPress={()=>void action(()=>alerts.document('auth'))}/>
        </View>
      ) : (
        <ScrollView
          key={tab}
          keyboardShouldPersistTaps="handled"
          className="flex-1"
          contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 16, paddingBottom: 24 }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={pullToRefresh} colors={[colors.brandDark]} />}
        >
          {failure ? (
            <View className="mb-3 gap-2 rounded-2xl bg-caution-soft p-4">
              <Text accessibilityRole="alert" className="text-sm text-caution">{failure}</Text>
              <Button label="Retry" onPress={refresh} variant="quiet" />
            </View>
          ) : null}
          {tab==='settings'&&<SettingsPanel state={state} premium={premium} save={saveOptions}
            openPremium={()=>setEditor({kind:'premium'})} clear={clearHistory} refresh={refresh}
            apps={()=>setEditor({kind:'apps'})} configure={configure} device={device}/>} 
          {tab === 'home' && <UpdateCard updates={updates} version={state.appVersion} compact />}
          {tab === 'home' || tab === 'settings' ? (
            <Monitor
              brand={palette.brand}
              settings={tab === 'settings'}
              state={state}
              configuring={configuring}
              configure={configure}
              onApps={() => setEditor({ kind: 'apps' })}
              onReview={async () => {
                try {
                  const review = await alerts.readReview();
                  setEditor({ kind: 'review', ...review });
                } catch {
                  Alert.alert('Could not load your review', 'Please try again.');
                }
              }}
              onKeywords={() => setEditor({ kind: 'keywords' })}
              device={device}
            />
          ) : tab === 'history' ? (
            <History
              entries={history}
              query={query}
              page={page}
              changeQuery={(value) => { setPage(0); setQuery(value); }}
              changePage={setPage}
              open={(entry) => setEditor({ kind: 'notification', entry })}
            />
          ) : (
            <Reminders state={state} entries={visible} filter={selectedFilter} open={reminderActions} />
          )}
          {tab === 'settings' && (
            <>
              <UpdateCard updates={updates} version={state.appVersion} />
              <View className="mt-5"><SectionTitle>About</SectionTitle><Card>
                <SettingRow circle icon="info" title="Priority Alerts" detail="Monitor selected apps, find messages and schedule reminders."/>
                <SettingRow circle icon="shield" title="Your notifications stay on this phone" detail="History and Follow Ups are stored locally. Files you export are separate copies."/>
              </Card></View>
              <LegalFooter version={state.appVersion} />
            </>
          )}
        </ScrollView>
      )}

      {notice ? (
        <View className="border-t border-outline bg-brand-soft px-5 py-3">
          <Text accessibilityLiveRegion="polite" className="text-sm font-semibold text-brand-ink">{notice}</Text>
        </View>
      ) : null}
      {followUpSheet && !state?.locked ? (
        <Sheet
          title={followUpSheet === 'menu' ? 'Follow Up' : 'Follow Up Rules'}
          close={() => setFollowUpSheet(null)}
        >
          {followUpSheet === 'menu' ? (
            <View className="gap-3">
              <Button label="Clear" icon="trash-2" variant="danger" disabled={clearing || !visible.length} onPress={confirmClearFollowUps} />
              <Button label="Follow Up Rules" icon="list" variant="quiet" onPress={() => setFollowUpSheet('rules')} />
            </View>
          ) : (
            <Rules follow o={options} save={saveOptions}/>
          )}
        </Sheet>
      ) : null}
      {actionReminder && !state?.locked ? (
        <Sheet title={actionReminder.title} close={() => setActionReminder(null)}>
          <View className="gap-3">
            <Button label="Edit" icon="edit-2" onPress={() => {
              const item = actionReminder;
              setActionReminder(null);
              setEditor({ kind: 'reminder', item });
            }} />
            <Button label={`Remind in ${options.snooze} min`} icon="clock" variant="quiet" onPress={() => {
              const id = actionReminder.id;
              setActionReminder(null);
              void action(() => alerts.snooze(id), 'Reminder rescheduled.');
            }} />
            <Button label="Mark done" icon="check" variant="quiet" onPress={() => {
              const id = actionReminder.id;
              setActionReminder(null);
              void action(() => alerts.complete(id), 'Reminder marked done.');
            }} />
            <Button label="Delete" icon="trash-2" variant="danger" onPress={() => {
              const item = actionReminder;
              setActionReminder(null);
              confirmDeleteReminder(item);
            }} />
          </View>
        </Sheet>
      ) : null}
      <FloatingNavigation selected={tab} onSelect={setTab} dark={dark} />
      {editor?.kind === 'premium' && <PremiumSheet premium={premium} close={closeEditor} />}

      {editor?.kind === 'review' && <ReviewSheet initial={editor} close={closeEditor} />}

      {editor?.kind === 'apps' && state && <AppPicker state={state} close={closeEditor} configure={configure} />}
      {editor?.kind === 'keywords' && state && <KeywordsEditor state={state} close={closeEditor} configure={configure} />}
      {editor?.kind === 'reminder' && state && !state.locked && (
        <ReminderEditor state={state} entry={editor.entry} item={editor.item} close={closeEditor} schedule={async (draft: ReminderDraft) => {
          const saved = await action(() => alerts.schedule(draft), draft.due ? 'Reminder scheduled.' : 'Saved to Pending.');
          if (saved) setSelectedFilter(draft.due ? 'Scheduled' : 'Pending');
          return saved;
        }} />
      )}
      {editor?.kind === 'notification' && !state?.locked && (
        <HistoryDetail
          bookmark={(flag)=>{const id=editor.entry.id;closeEditor();void action(()=>alerts.bookmark(id,flag))}}
          entry={editor.entry}
          close={closeEditor}
          remind={(entry) => setEditor({ kind: 'reminder', entry })}
          openSource={(entry) => { closeEditor(); void device('openSource', entry.source); }}
          deleteEntry={(entry) => {
            Alert.alert('Delete saved notification?', 'This removes the entry from History.', [
              { text: 'Cancel', style: 'cancel' },
              { text: 'Delete', style: 'destructive', onPress: () => { closeEditor(); void action(() => alerts.deleteHistory(entry.id)); } },
            ]);
          }}
        />
      )}
    </View>
    </VariableContextProvider>
    </Language.Provider>
  );
}

function FloatingNavigation({ selected, onSelect, dark }: {
  dark:boolean;
  selected: Tab;
  onSelect: (tab: Tab) => void;
}) {
  const label=useLabel();
  const insets = useSafeAreaInsets();

  return (
    <View style={{ paddingLeft: insets.left + 16, paddingRight: insets.right + 16, paddingBottom: insets.bottom + 12 }}>
      <View
        className="w-full max-w-[420px] self-center rounded-[30px]"
        style={{ padding: 6, borderWidth: 1, borderColor: 'rgba(255,255,255,0.92)', backgroundColor: dark?'#23364A':'rgba(247,251,255,0.94)', elevation: 8, shadowColor: colors.ink, shadowOpacity: 0.14, shadowRadius: 18, shadowOffset: { width: 0, height: 6 } }}
      >
        <View accessibilityRole="tablist" className="flex-row gap-1">
          {tabs.map((item) => {
            const active = selected === item.id;
            return (
              <Pressable
                key={item.id}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
                onPress={() => onSelect(item.id)}
                className="min-w-0 flex-1 items-center justify-center gap-1 rounded-[23px] px-1 active:opacity-75"
                style={{ minHeight: 60, paddingVertical: 5, borderWidth: 1, borderColor: active ? 'rgba(255,255,255,0.86)' : 'transparent', backgroundColor: active ? 'rgba(168,197,211,0.32)' : 'transparent' }}
              >
                <Icon name={item.icon} size={20} color={active ? colors.ink : colors.muted} />
                <Text numberOfLines={1} adjustsFontSizeToFit className={`text-center text-xs font-semibold ${active ? 'text-ink' : 'text-muted'}`}>
                  {label(item.label)}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>
    </View>
  );
}

function HomeApps({ state, onApps, watching }: {
  state: DeviceState;
  onApps: () => void;
  watching: boolean;
}) {
  const [apps, setApps] = useState<WatchedApp[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const empty = !state.allApps && state.selected.length === 0;

  useEffect(() => {
    if (empty) return;
    let generation = 0;
    async function load() {
      const request = ++generation;
      try {
        const installed = await alerts.apps();
        if (request !== generation) return;
        setApps(installed);
        setFailed(false);
      } catch {
        if (request === generation) setFailed(true);
      }
    }
    void load();
    const subscription = AppState.addEventListener('change', status => {
      if (status === 'active') void load();
    });
    return () => { generation++; subscription.remove(); };
  }, [empty]);

  const selected = new Set(state.selected);
  const listed = state.allApps ? apps : apps?.filter(app => selected.has(app.package));
  const previewSize = 6;
  return (
    <View>
      <View className="flex-row items-center justify-between">
        <SectionTitle>{watching ? 'Monitored apps' : 'Watched apps'}</SectionTitle>
        <Pressable accessibilityRole="button" accessibilityLabel="Manage watched apps" onPress={onApps}
          className="min-h-11 flex-row items-center gap-1 px-2 pb-2 active:opacity-60">
          <Text className="text-sm font-bold text-brand-dark">{empty ? 'Choose apps' : 'Manage'}</Text>
          <Icon name="chevron-right" size={16} color={colors.brandDark} />
        </Pressable>
      </View>
      <Card>
        {empty ? (
          <Text className="p-4 text-sm text-muted">Choose the apps you want to monitor.</Text>
        ) : failed ? (
          <Text className="p-4 text-sm text-caution">Could not load apps. Open Manage to check your selection.</Text>
        ) : !listed ? (
          <ActivityIndicator accessibilityLabel="Loading apps" color={colors.brandDark} className="py-5" />
        ) : listed.length === 0 ? (
          <Text className="p-4 text-sm text-muted">No apps available to display.</Text>
        ) : (
          <>
            {state.allApps && <Text className="px-4 pt-3 text-sm text-muted">All eligible apps</Text>}
            {(expanded ? listed : listed.slice(0, previewSize)).map((app, index) => (
              <View key={app.package} className={`flex-row items-center gap-3 px-4 py-3 ${index ? 'border-t border-outline' : ''}`}>
                <AppIcon source={app.package} />
                <Text className="min-w-0 flex-1 text-base font-semibold text-ink" numberOfLines={2}>{app.name}</Text>
              </View>
            ))}
            {listed.length > previewSize && (
              <Pressable accessibilityRole="button" accessibilityState={{ expanded }} onPress={() => setExpanded(value => !value)}
                className="min-h-12 flex-row items-center justify-center gap-2 border-t border-outline active:bg-brand-soft">
                <Text className="text-sm font-bold text-brand-dark">{expanded ? 'Show fewer' : `Show all ${listed.length} apps`}</Text>
                <Icon name={expanded ? 'chevron-up' : 'chevron-down'} size={16} color={colors.brandDark} />
              </Pressable>
            )}
          </>
        )}
      </Card>
    </View>
  );
}

const alertModes = [
  { id: 'all', label: 'All Messages', detail: 'Alert for every new notification saved from watched apps and chats.' },
  { id: 'keywords', label: 'Keywords Only', detail: 'Alert when the title or message contains an urgent keyword.' },
  { id: 'history', label: 'History Only', detail: 'Save messages without an alert. Scheduled reminders still work.' },
] as const;

function Monitor({ brand, settings, state, configuring, configure, onApps, onKeywords, onReview, device }: {
  brand: string;
  settings: boolean;
  state: DeviceState;
  configuring: boolean;
  configure: (options: MonitorOptions) => Promise<boolean>;
  onApps: () => void;
  onKeywords: () => void;
  onReview: () => void;
  device: (action: DeviceAction) => Promise<boolean>;
}) {
  const label=useLabel();
  const [backend, setBackend] = useState("Checking Rust backend...");
  const [chatSheet, setChatSheet] = useState(false);
  const [modeSheet, setModeSheet] = useState(false);
  const modeLabel = alertModes.find(mode => mode.id === state.alertMode)?.label;
  const [chatName, setChatName] = useState('');
  const [chatPackage, setChatPackage] = useState('');
  const [conversationId, setConversationId] = useState('');
  const [chats, setChats] = useState<WatchedChat[]>([]);
  const [editingChat, setEditingChat] = useState<string | null>(null);
  const [chatStatus, setChatStatus] = useState('');
  const [savingChat, setSavingChat] = useState(false);
  const [diagnostics, setDiagnostics] = useState<BackendDiagnostics | { error: string } | null>(null);
  useEffect(() => {
    let active = true;
    alerts.watchedChats().then((data) => {
      if (active) setChats((data as { chats: WatchedChat[] }).chats);
    }).catch(() => { if (active) setChatStatus('Could not load chat filters.'); });
    return () => { active = false; };
  }, []);
  function editChat(chat?: WatchedChat) {
    setEditingChat(chat?.id ?? null);
    setChatPackage(chat?.app_package ?? '');
    setChatName(chat?.name ?? '');
    setConversationId(chat?.conversation_id ?? '');
    setChatStatus('');
  }
  async function saveChat() {
    if (savingChat) return;
    const pkg = chatPackage.trim();
    if (!pkg || !chatName.trim()) { setChatStatus('Enter an app package and conversation name.'); return; }
    if (!state.allApps && !state.selected.includes(pkg)) {
      setChatStatus('Select this app in Watched apps first. Check the package name there.');
      return;
    }
    setSavingChat(true);
    try {
      const current = await alerts.watchedChats() as { chats: WatchedChat[] };
      const item = { id: editingChat ?? Date.now().toString(), app_package: pkg, conversation_id: conversationId.trim() || null, name: chatName.trim(), enabled: true };
      if (editingChat && !current.chats.some(chat => chat.id === editingChat && chat.app_package === pkg)) {
        throw new Error('Chat filter changed. Reopen Settings and try again.');
      }
      const updated = editingChat ? current.chats.map(chat => chat.id === editingChat ? item : chat) : [...current.chats, item];
      await alerts.watchChats(updated);
      setChats(updated);
      editChat();
      setChatSheet(false);
    } catch (error) {
      setChatStatus(error instanceof Error ? error.message : 'Could not save watched chat');
    } finally { setSavingChat(false); }
  }
  useEffect(() => { let mounted = true; backendHealth().then(info => { if (mounted) setBackend(info.engine + " " + info.version + " connected"); }).catch(error => { if (mounted) setBackend(error.message); }); return () => { mounted = false; }; }, []);
  const watching = state.access && state.enabled && state.connected;
  const selection = state.allApps ? 'All eligible apps' : state.selected.length ? `${state.selected.length} selected` : 'Choose apps to watch';
  const status = !state.access ? 'Set up monitoring'
    : watching ? 'Monitoring is on' : state.enabled ? 'Connecting to Android' : 'Monitoring is paused';

  if (!settings) return (
    <View className="gap-5">
      <View className="overflow-hidden rounded-[26px] bg-brand px-5 pb-5 pt-4" style={{ backgroundColor: brand }}>
        <View pointerEvents="none" className="absolute -right-14 -top-16 size-44 rounded-full border border-brand-ink/20" />
        <View pointerEvents="none" className="absolute -right-20 -top-24 size-60 rounded-full border border-brand-ink/20" />
        <View className="flex-row items-center justify-between">
          <View className="size-11 items-center justify-center rounded-2xl bg-brand-ink">
            <Icon name="activity" size={21} color="white" />
          </View>
          <Switch
            accessibilityLabel="Monitor notifications"
            value={state.enabled}
            onValueChange={(enabled) => {
              if (enabled && !state.allApps && state.selected.length === 0) onApps();
              else void configure({ enabled });
            }}
            disabled={configuring}
            thumbColor={colors.surface}
            trackColor={{ false: colors.brandDark, true: colors.brandInk }}
          />
        </View>
        <Text accessibilityRole="header" className="mt-3 text-[29px] leading-9 font-extrabold tracking-tight text-brand-ink">{label(status)}</Text>
        <Text className="mt-1.5 text-sm leading-5 text-brand-ink">
          {!state.access ? 'Allow notification access to monitor the apps you choose.'
            : watching ? `${selection} · ${modeLabel}` : state.enabled ? 'Check Notification Access if Android stays disconnected.'
            : 'Turn on monitoring to save notifications and apply your alert mode.'}
        </Text>
        {!state.access || (state.enabled && !state.connected) ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => void device('listenerSettings')}
            className="mt-4 min-h-11 flex-row items-center gap-2 self-start rounded-xl bg-brand-ink px-4 py-2.5 active:opacity-80"
          >
            <Text className="text-sm font-bold text-white">{label(state.access ? 'Check notification access' : 'Allow notification access')}</Text>
            <Icon name="arrow-up-right" size={16} color="white" />
          </Pressable>
        ) : null}
      </View>
      <HomeApps key={state.allApps ? '*' : state.selected.join(',')} state={state} watching={watching} onApps={onApps} />
    </View>
  );

  return (
    <View className="gap-5">
      <View>
        <SectionTitle>Monitoring</SectionTitle>
        <Text accessibilityLabel="Backend status" className="mb-3 text-sm text-muted">{backend}</Text>
        <Card>
          <SettingRow icon={require('./assets/settings/watched-app.png')} title="Watched apps" detail={selection} onPress={onApps} />
          <View className="ml-[72px] h-px bg-outline" />
          <SettingRow
            icon={require('./assets/settings/specific-chat.png')}
            title="Watched specific chat"
            detail={chats.filter(chat => chat.enabled).map(chat => chat.name).join(', ') || 'Add an exact app conversation'}
            onPress={() => { editChat(); setChatSheet(true); }}
          />
          <View className="ml-[72px] h-px bg-outline" />
          <SettingRow
            icon={require('./assets/settings/keywords.webp')}
            title="Urgent keywords"
            detail={state.keywords.length ? state.keywords.join(' · ') : 'No keywords set'}
            onPress={onKeywords}
          />
          <View className="ml-[72px] h-px bg-outline" />
          <SettingRow icon="sliders" title="Alert Mode" detail={modeLabel} onPress={() => setModeSheet(true)} circle />
        </Card>
      </View>
      {modeSheet && (
        <Sheet title="Alert Mode" close={() => setModeSheet(false)}>
          <Card>
            {alertModes.map(mode => {
              const checked = mode.id === state.alertMode;
              return (
                <Pressable key={mode.id} accessibilityRole="radio" accessibilityState={{ checked, disabled: configuring }}
                  disabled={configuring} className={`flex-row items-center gap-3 p-4 ${checked ? 'bg-brand-soft' : 'active:bg-surface'}`}
                  onPress={async () => {
                    if (checked || await configure({ alertMode: mode.id })) {
                      setModeSheet(false);
                      if (mode.id === 'keywords' && !state.keywords.length) onKeywords();
                    }
                  }}>
                  <Icon name={checked ? 'check-circle' : 'circle'} color={checked ? colors.brandDark : colors.muted} />
                  <View className="flex-1 gap-1">
                    <Text className="text-base font-bold text-ink">{mode.label}</Text>
                    <Text className="text-sm leading-5 text-muted">{mode.detail}</Text>
                  </View>
                </Pressable>
              );
            })}
          </Card>
        </Sheet>
      )}
      {chatSheet ? (
        <Sheet title="Watched specific chat" close={() => setChatSheet(false)}>
          <View className="gap-3">
            <Text className="text-sm text-muted">For apps with chat filters, only matching conversations reach History and alerts. Use the exact notification title or a conversation ID. An ID takes priority over the name.</Text>
            {chats.filter(chat => chat.enabled).map(chat => (
              <Button key={chat.id} variant="quiet" icon="edit-2" disabled={savingChat} label={`Edit ${chat.name} (${chat.app_package})`} onPress={() => editChat(chat)} />
            ))}
            {editingChat && <Button variant="quiet" label="Add another chat" disabled={savingChat} onPress={() => editChat()} />}
            <TextInput editable={!editingChat} autoCapitalize="none" autoCorrect={false} value={chatPackage} onChangeText={setChatPackage} placeholder="App package, for example com.whatsapp" placeholderTextColor={colors.muted} className="rounded-xl border border-outline bg-card px-4 py-3 text-ink" />
            <TextInput value={chatName} onChangeText={setChatName} placeholder="Conversation name" placeholderTextColor={colors.muted} className="rounded-xl border border-outline bg-card px-4 py-3 text-ink" />
            <TextInput value={conversationId} onChangeText={setConversationId} placeholder="Conversation ID (optional)" placeholderTextColor={colors.muted} className="rounded-xl border border-outline bg-card px-4 py-3 text-ink" />
            {chatStatus ? <Text accessibilityRole="alert" className="text-sm text-caution">{chatStatus}</Text> : null}
            <Button label={editingChat ? 'Update watched chat' : 'Save watched chat'} icon="check" disabled={savingChat} onPress={saveChat} />
          </View>
        </Sheet>
      ) : null}
      <View>
        <SectionTitle>Alerts and reminders</SectionTitle>
        <Card>
          <SettingRow
            icon="bell"
            title="Android notifications"
            detail={state.posting && state.reminderPosting ? 'Allowed' : 'Allow sounds and reminder notifications'}
            onPress={() => void device('postingPermission')}
          />
          <View className="ml-14 h-px bg-outline" />
          <SettingRow
            icon="volume-2"
            title="Message alert sound"
            detail={!state.posting ? 'Notifications blocked' : state.alertSound ? 'Urgent alarms · Sound enabled' : 'Silent · Tap to choose a sound'}
            onPress={() => void device(state.posting ? 'alertSoundSettings' : 'postingPermission')}
          />
          <View className="ml-14 h-px bg-outline" />
          <SettingRow
            icon="maximize"
            title="Full-screen alarm"
            detail={state.fullScreen && !state.fullScreenAllowed ? 'Android approval required' : 'When supported on the lock screen'}
            toggle={<Switch
              accessibilityLabel="Full-screen alarm"
              value={state.fullScreen}
              disabled={configuring}
              onValueChange={(value) => void configure({ fullScreen: value })}
              trackColor={{ true: colors.brand }}
            />}
          />
          {state.fullScreen && !state.fullScreenAllowed ? (
            <SettingRow icon="external-link" title="Open full-screen settings" onPress={() => void device('fullScreenSettings')} />
          ) : null}
          <View className="ml-14 h-px bg-outline" />
          <SettingRow
            icon="clock"
            title="Exact reminders"
            detail={state.exact ? 'Allowed' : 'Reminders may arrive late without access'}
            onPress={() => void device('exactSettings')}
          />
        </Card>
      </View>
      <View>
        <SectionTitle>Diagnostics</SectionTitle>
        <Card>
          <SettingRow icon="activity" title="Backend diagnostics" detail="Anonymous counts since app start" onPress={() => {
            void backendCommand('backend.diagnostics')
              .then(data => setDiagnostics(data as BackendDiagnostics))
              .catch(error => setDiagnostics({ error: error instanceof Error ? error.message : 'Diagnostics unavailable.' }));
          }} />
        </Card>
      </View>
      {diagnostics ? (
        <Sheet title="Backend diagnostics" close={() => setDiagnostics(null)}>
          <View className="mb-3 gap-1">
            <Text className="text-base font-bold text-ink">{status}</Text>
            <Text className="text-sm text-ink">Last watched notification: {state.lastCapture}</Text>
            <Text className="text-sm text-ink">Urgent alerts: {state.posting ? 'Allowed' : 'Blocked'}</Text>
          </View>
          {'error' in diagnostics ? (
            <Text accessibilityRole="alert" className="text-sm text-caution">{diagnostics.error}</Text>
          ) : (
            <View className="gap-2">
              <Text className="text-sm text-muted">Counts reset when the app process restarts. Notification text and chat names are not included.</Text>
              <Text className="text-base text-ink">Requests: {diagnostics.requests_total}</Text>
              <Text className="text-base text-ink">Errors: {diagnostics.errors_total}</Text>
              <Text className="text-base text-ink">Slowest request: {diagnostics.max_request_us} microseconds</Text>
              <Text className="text-base text-ink">Last error code: {diagnostics.last_error_code ?? 'None'}</Text>
              <Text className="text-base text-ink">Watched apps: {diagnostics.watched_apps}</Text>
              <Text className="text-base text-ink">Watched chats: {diagnostics.watched_chats}</Text>
              <Text className="text-base text-ink">Follow Ups: {diagnostics.followups}</Text>
              <Text className="text-base text-ink">Matched notifications: {diagnostics.matches}</Text>
              <Text className="text-base text-ink">App rejections: {diagnostics.app_rejections}</Text>
              <Text className="text-base text-ink">Chat rejections: {diagnostics.chat_rejections}</Text>
              <Text className="text-base text-ink">Listener: {state.connected ? 'Connected' : 'Disconnected'}</Text>
              <Text className="text-base text-ink">Notification access: {state.access ? 'Allowed' : 'Missing'}</Text>
              <Text className="text-base text-ink">Reminder notifications: {state.reminderPosting ? 'Allowed' : 'Blocked'}</Text>
              <Text className="text-base text-ink">Exact reminders: {state.exact ? 'Allowed' : 'Unavailable'}</Text>
            </View>
          )}
        </Sheet>
      ) : null}
      <Button label="Test message alert" icon="bell" variant="quiet" onPress={() => void device('testMessageAlert')} />
      <Card>
        <SettingRow icon="star" title="Rate Priority Alerts" detail="Write, edit or share your review" onPress={onReview} />
      </Card>
    </View>
  );
}

function SettingRow({ icon, title, detail, onPress, toggle, circle = false }: {
  icon: IconName | ImageSourcePropType;
  circle?: boolean;
  title: string;
  detail?: string;
  onPress?: () => void;
  toggle?: React.ReactNode;
}) {
  const label=useLabel();
  const content = (
    <>
      <View className={circle || typeof icon !== 'string'
        ? 'size-11 shrink-0 items-center justify-center overflow-hidden rounded-full border border-outline bg-card'
        : 'size-8 items-center justify-center rounded-[11px] bg-brand-soft'}>
        {typeof icon === 'string'
          ? <Icon name={icon} size={circle ? 20 : 16} color={colors.brandDark} />
          : <Image source={icon} style={{ width: 34, height: 34 }} resizeMode="contain" accessible={false} />}
      </View>
      <View className="min-w-0 flex-1 gap-1">
        <Text className="text-sm font-bold text-ink">{label(title)}</Text>
        {detail ? <Text numberOfLines={2} className="text-xs leading-4 text-muted">{detail}</Text> : null}
      </View>
      {toggle ?? <Icon name="chevron-right" size={18} color={colors.muted} />}
    </>
  );
  const layout = 'min-h-16 flex-row items-center gap-3 px-4 py-3';
  return onPress
    ? <Pressable accessibilityRole="button" onPress={onPress} className={`${layout} active:bg-surface`}>{content}</Pressable>
    : <View className={layout}>{content}</View>;
}

function History({ entries, query, page, changeQuery, changePage, open }: {
  entries: HistoryEntry[];
  query: string;
  page: number;
  changeQuery: (value: string) => void;
  changePage: (value: number) => void;
  open: (entry: HistoryEntry) => void;
}) {
  return (
    <View className="gap-3">
      <View className="min-h-12 flex-row items-center gap-3 rounded-2xl border border-outline bg-card px-4">
        <Icon name="search" color={colors.muted} size={18} />
        <TextInput
          accessibilityLabel="Search captured notifications"
          autoCapitalize="none"
          value={query}
          onChangeText={changeQuery}
          placeholder="Search messages or apps"
          placeholderTextColor={colors.muted}
          className="min-h-12 flex-1 text-base text-ink"
        />
      </View>
      <Text className="ml-1 text-xs font-medium text-muted">Stored on this phone for up to 7 days.</Text>
      {entries.length === 0 && <Empty icon="inbox" title="No notifications found" detail={query ? 'Try a different search.' : 'Notifications from watched apps will appear here.'} />}
      {entries.map((entry) => (
        <Card key={entry.id}>
          <Pressable accessibilityRole="button" onPress={() => open(entry)} className="flex-row items-start gap-3 p-4 active:bg-surface">
            <AppIcon source={entry.source} />
            <View className="flex-1 gap-1">
              {!!entry.flag&&<Text className="text-xs font-bold text-brand-dark">{entry.flag==='pinned'?'Pinned':'Archived'}</Text>}
              <Text className="text-sm font-bold text-ink" numberOfLines={1}>{entry.title || entry.app}</Text>
              <Text className="text-xs text-muted" numberOfLines={1}>{entry.app} · {dateLabel(entry.received)}</Text>
              {entry.body ? <Text className="text-sm leading-5 text-muted" numberOfLines={2}>{entry.body}</Text> : null}
              {entry.outcome === 'blocked' ? <Text className="text-xs font-semibold text-caution">Alert blocked</Text> : null}
            </View>
            {entry.matched || entry.outcome === 'alerted' ? <Icon name="zap" size={16} color={colors.brandDark} /> : null}
            <Icon name="chevron-right" size={16} color={colors.muted} />
          </Pressable>
        </Card>
      ))}
      {page > 0 || entries.length === 50 ? (
        <View className="flex-row items-center justify-between gap-2">
          <Button label="Previous" variant="quiet" disabled={page === 0} onPress={() => changePage(page - 1)} />
          <Text className="text-xs text-muted">Page {page + 1}</Text>
          <Button label="Next" variant="quiet" disabled={entries.length < 50} onPress={() => changePage(page + 1)} />
        </View>
      ) : null}
    </View>
  );
}

function HistoryDetail({ entry, close, remind, openSource, deleteEntry, bookmark }: {
  bookmark:(flag:string)=>void;
  entry: HistoryEntry;
  close: () => void;
  remind: (entry: HistoryEntry) => void;
  openSource: (entry: HistoryEntry) => void;
  deleteEntry: (entry: HistoryEntry) => void;
}) {
  return (
    <Sheet title={entry.title || 'Notification'} close={close}>
      <View className="gap-3">
        <View className="flex-row items-center gap-2">
          <AppIcon source={entry.source} size={26} />
          <Text className="min-w-0 flex-1 text-xs text-muted">{entry.app} · {dateLabel(entry.received)}</Text>
        </View>
        {entry.body ? <Text selectable className="text-base leading-6 text-ink">{entry.body}</Text> : null}
        {entry.matched || entry.outcome !== 'saved' ? (
          <Text className="rounded-xl bg-brand-soft px-3 py-2 text-sm text-brand-ink">
            {entry.matched ? `Matched "${entry.matched}". ` : ''}
            {entry.outcome==='quiet'?'Quiet hours':entry.outcome==='filtered'?'Outside alarm rules':entry.outcome === 'alerted' ? 'Alert posted.' : 'Alert unavailable.'}
          </Text>
        ) : null}
        <Button label="Remind later" icon="clock" onPress={() => remind(entry)} />
        <Button label={entry.flag==='pinned'?'Unpin':'Pin'} icon="star" variant="quiet" onPress={()=>bookmark(entry.flag==='pinned'?'':'pinned')}/>
        <Button label={entry.flag==='archived'?'Unarchive':'Archive'} icon="archive" variant="quiet" onPress={()=>bookmark(entry.flag==='archived'?'':'archived')}/>
        <Button label="Open source app" icon="external-link" onPress={() => openSource(entry)} variant="quiet" />
        <Button label="Delete entry" icon="trash-2" onPress={() => deleteEntry(entry)} variant="danger" />
      </View>
    </Sheet>
  );
}

function Reminders({ state, entries, open, filter }: {
  filter: FollowUpFilter;
  state: DeviceState;
  entries: ReminderItem[];
  open: (item: ReminderItem) => void;
}) {
  return (
    <View className="gap-3">
      {!state.reminderPosting || !state.posting ? (
        <Text className="rounded-2xl bg-caution-soft p-4 text-sm leading-5 text-caution">
          Check Android notifications in Settings to make sure reminder alerts can appear.
        </Text>
      ) : null}
      {entries.length === 0 ? (
        <Empty icon="clock" title={`No ${filter.toLowerCase()} reminders`} detail="Use the plus button to schedule a reminder, or open a saved notification to follow up later." />
      ) : entries.map((item) => {
        const status = filter;
        return (
          <Card key={item.id}>
            <Pressable accessibilityRole="button" onPress={() => open(item)} className="min-h-17 flex-row items-center gap-3 p-4 active:bg-surface">
              <View className="size-9 items-center justify-center rounded-xl bg-brand-soft">
                <Icon name={status === 'Done' ? 'check' : item.loud ? 'volume-2' : 'clock'} size={17} color={colors.brandDark} />
              </View>
              <View className="flex-1 gap-1">
                <Text className="text-sm font-bold text-ink">{item.title}</Text>
                <Text className={`text-xs ${status === 'Overdue' ? 'text-caution' : 'text-muted'}`}>{status}{item.due ? ' - ' + dateLabel(item.due) : ''}</Text>
              </View>
              <Icon name="more-vertical" size={18} color={colors.muted} />
            </Pressable>
          </Card>
        );
      })}
    </View>
  );
}
