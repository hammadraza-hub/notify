import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, Switch, View } from 'react-native';
import { Text, TextInput } from './typography';

import { alerts, type DeviceState, type HistoryEntry, type MonitorOptions, type ReminderDraft, type ReminderItem, type WatchedApp } from './native';
import { AppIcon, Button, Card, Icon, Sheet, colors, dateLabel } from './ui';

const inputClass = 'min-h-12 rounded-2xl border border-outline bg-card px-4 py-3 text-base text-ink';
type Configure = (options: MonitorOptions) => Promise<boolean>;

export function AppPicker({ state, close, configure }: {
  state: DeviceState;
  close: () => void;
  configure: Configure;
}) {
  const [allApps, setAllApps] = useState(state.allApps);
  const [selected, setSelected] = useState(new Set(state.selected));
  const [query, setQuery] = useState('');
  const [apps, setApps] = useState<WatchedApp[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    void alerts.apps().then(
      (value) => { if (active) setApps(value); },
      () => { if (active) setLoadError(true); },
    );
    return () => { active = false; };
  }, []);

  const needle = query.trim().toLowerCase();
  const listed = apps?.filter((app) => `${app.name} ${app.package}`.toLowerCase().includes(needle));

  function toggle(packageName: string) {
    setSelected((previous) => {
      const next = new Set(previous);
      if (next.has(packageName)) next.delete(packageName);
      else next.add(packageName);
      return next;
    });
  }

  async function save() {
    setSaving(true);
    const firstSelection = !state.allApps && state.selected.length === 0;
    const enabled = (firstSelection || state.enabled) && (allApps || selected.size > 0);
    const saved = await configure({ allApps, selected: [...selected], enabled });
    setSaving(false);
    if (saved) close();
  }

  return (
    <Sheet title="Watched apps" close={close}>
      <View className="gap-3">
        <Card>
          <View className="flex-row items-center gap-3 px-4 py-3.5">
            <View className="flex-1 gap-1">
              <Text className="text-base font-bold text-ink">Watch all eligible apps</Text>
              <Text className="text-sm leading-5 text-muted">Save notifications Android shares from other apps.</Text>
            </View>
            <Switch value={allApps} onValueChange={setAllApps} trackColor={{ true: colors.brand }} accessibilityLabel="Watch all eligible apps" />
          </View>
        </Card>
        {!allApps && (
          <>
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder="Search installed apps"
              placeholderTextColor={colors.muted}
              autoCapitalize="none"
              accessibilityLabel="Search installed apps"
              className={inputClass}
            />
            {loadError && <Text className="text-sm text-caution">Could not load installed apps. Reopen this picker to retry.</Text>}
            {!apps && !loadError && <ActivityIndicator color={colors.brandDark} className="py-5" />}
            {listed?.length === 0 && <Text className="py-3 text-center text-muted">No matching apps</Text>}
            {Boolean(listed?.length) && (
              <Card>
                {listed?.map((app) => {
                  const checked = selected.has(app.package);
                  return (
                    <Pressable
                      key={app.package}
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked }}
                      onPress={() => toggle(app.package)}
                      className="min-h-14 flex-row items-center gap-3 border-b border-outline px-4 py-2.5 active:bg-brand-soft"
                    >
                      <AppIcon source={app.package} />
                      <View className="min-w-0 flex-1">
                        <Text className="text-sm font-bold text-ink" numberOfLines={1}>{app.name}</Text>
                        <Text className="text-xs text-muted" numberOfLines={1}>{app.package}</Text>
                      </View>
                      <View className={`size-6 items-center justify-center rounded-lg border ${checked ? 'border-brand bg-brand' : 'border-outline bg-card'}`}>
                        {checked && <Icon name="check" size={15} color={colors.brandInk} />}
                      </View>
                    </Pressable>
                  );
                })}
              </Card>
            )}
          </>
        )}
        <Button label={allApps ? 'Watch all eligible apps' : `Save selection (${selected.size})`} onPress={save} disabled={saving} />
      </View>
    </Sheet>
  );
}

export function KeywordsEditor({ state, close, configure }: {
  state: DeviceState;
  close: () => void;
  configure: Configure;
}) {
  const [input, setInput] = useState(state.keywords.join(', '));
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  async function save() {
    const words = [...new Set(input.split(/[,\n]/).map((word) => word.trim()).filter(Boolean))];
    if (words.length > 25 || words.some((word) => word.length > 80)) {
      setError('Use at most 25 words or phrases, each up to 80 characters.');
      return;
    }
    setSaving(true);
    const saved = await configure({ keywords: words.join(', ') });
    setSaving(false);
    if (saved) close();
  }

  return (
    <Sheet title="Urgent keywords" close={close}>
      <View className="gap-4">
        <Text className="text-sm leading-5 text-muted">These words apply in Keywords Only mode. Separate words or phrases with commas. An empty list silences keyword alerts.</Text>
        <TextInput
          value={input}
          onChangeText={(value) => { setInput(value); setError(''); }}
          placeholder="urgent, asap, emergency"
          placeholderTextColor={colors.muted}
          multiline
          textAlignVertical="top"
          accessibilityLabel="Urgent words or phrases"
          className={`${inputClass} min-h-28`}
        />
        {error !== '' && <Text accessibilityRole="alert" className="text-sm text-caution">{error}</Text>}
        <Button label="Save keywords" onPress={save} disabled={saving} />
      </View>
    </Sheet>
  );
}

export function ReminderEditor({ state, entry, item, close, schedule }: {
  state: DeviceState;
  entry?: HistoryEntry;
  item?: ReminderItem;
  close: () => void;
  schedule: (draft: ReminderDraft) => Promise<boolean>;
}) {
  const [title, setTitle] = useState(item?.title ?? (entry ? `Reply in ${entry.app}` : ''));
  const [minutes, setMinutes] = useState(15);
  const [custom, setCustom] = useState<Date | null>(item?.due ? new Date(item.due) : null);
  const [loud, setLoud] = useState(item?.loud ?? false);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  async function pickDate() {
    try {
      const selected = await alerts.pickReminderDate(custom?.getTime() ?? Date.now() + minutes * 60000);
      if (selected === null) return;
      setError('');
      setCustom(new Date(selected));
    } catch {
      setError('Could not open the date and time picker.');
    }
  }

  async function save() {
    const due = custom?.getTime() ?? Date.now() + minutes * 60000;
    if (!title.trim() || due <= Date.now()) {
      setError(!title.trim() ? 'Enter a reminder name.' : 'Choose a time in the future.');
      return;
    }
    setSaving(true);
    const saved = await schedule({ id: item?.id, title: title.trim(), due, loud, source: entry?.source ?? item?.source ?? undefined });
    setSaving(false);
    if (saved) close();
  }

  async function savePending() {
    if (!title.trim()) { setError('Enter a reminder name.'); return; }
    setSaving(true);
    const saved = await schedule({ id: item?.id, title: title.trim(), due: 0, loud, source: entry?.source ?? item?.source ?? undefined });
    setSaving(false);
    if (saved) close();
  }

  return (
    <Sheet title={item ? 'Edit reminder' : 'New reminder'} close={close}>
      <View className="gap-4">
        <TextInput
          value={title}
          onChangeText={(text) => { setTitle(text); setError(''); }}
          maxLength={160}
          placeholder="Reminder name"
          placeholderTextColor={colors.muted}
          accessibilityLabel="Reminder name"
          className={inputClass}
        />
        <View className="flex-row flex-wrap gap-2">
          {[1, 15, 60].map((option) => {
            const active = !custom && option === minutes;
            return (
              <Pressable
                key={option}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                onPress={() => { setMinutes(option); setCustom(null); setError(''); }}
                className={`min-h-11 justify-center rounded-full border px-4 ${active ? 'border-brand bg-brand-soft' : 'border-outline bg-card'}`}
              >
                <Text className="text-sm font-bold text-ink">{option === 60 ? '1 hour' : `${option} min`}</Text>
              </Pressable>
            );
          })}
          <Pressable
            accessibilityRole="button"
            onPress={pickDate}
            className={`min-h-11 flex-row items-center gap-2 rounded-full border px-4 ${custom ? 'border-brand bg-brand-soft' : 'border-outline bg-card'}`}
          >
            <Icon name="calendar" size={15} />
            <Text className="text-sm font-bold text-ink">{custom ? dateLabel(custom.getTime()) : 'Custom'}</Text>
          </Pressable>
        </View>
        <Card>
          <View className="flex-row items-center gap-3 px-4 py-3">
            <View className="flex-1">
              <Text className="text-base font-bold text-ink">Use alarm sound</Text>
              <Text className="text-sm text-muted">Otherwise use a normal notification.</Text>
            </View>
            <Switch value={loud} onValueChange={setLoud} trackColor={{ true: colors.brand }} accessibilityLabel="Use alarm sound" />
          </View>
        </Card>
        {!state.exact && <Text className="text-sm leading-5 text-caution">Android may deliver this reminder late. You can enable exact reminders in Monitor.</Text>}
        {!(loud ? state.posting : state.reminderPosting) && <Text className="text-sm leading-5 text-caution">Enable Android notifications to receive this alert.</Text>}
        {error !== '' && <Text accessibilityRole="alert" className="text-sm text-caution">{error}</Text>}
        <Button label={item ? 'Save schedule' : 'Schedule reminder'} icon="clock" onPress={save} disabled={saving} />
        <Button label="Save to Pending" icon="inbox" variant="quiet" onPress={savePending} disabled={saving} />
      </View>
    </Sheet>
  );
}
