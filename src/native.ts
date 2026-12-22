import { NativeModule, requireOptionalNativeModule } from 'expo';

export type DeviceState = {
  appVersion: string;
  options: string;
  roman: boolean;
  accent: string;
  locked: boolean;
  reviewPending: boolean;
  alertMode: 'all' | 'keywords' | 'history';
  alertSound: boolean;
  access: boolean;
  connected: boolean;
  lastCapture: string;
  posting: boolean;
  reminderPosting: boolean;
  exact: boolean;
  fullScreen: boolean;
  fullScreenAllowed: boolean;
  enabled: boolean;
  allApps: boolean;
  showReminders: boolean;
  selected: string[];
  keywords: string[];
};

export type WatchedApp = { package: string; name: string };
export type WatchedChat = {
  id: string;
  app_package: string;
  conversation_id?: string | null;
  name: string;
  enabled: boolean;
};
export type HistoryEntry = {
  id: number;
  source: string;
  app: string;
  title: string;
  body: string;
  received: number;
  matched: string | null;
  flag: '' | 'pinned' | 'archived';
  outcome: 'saved' | 'matched' | 'alerted' | 'blocked' | 'quiet' | 'filtered';
};
export type ReminderItem = {
  id: number;
  title: string;
  source: string | null;
  due: number;
  loud: boolean;
  state: 'pending' | 'scheduled' | 'due' | 'done';
  status?: 'pending' | 'scheduled' | 'overdue' | 'done' | null;
};
export type ReminderDraft = { id?: number; title: string; due: number; loud: boolean; source?: string };
export type MonitorOptions = Partial<Pick<DeviceState, 'enabled' | 'allApps' | 'selected' | 'fullScreen' | 'alertMode'>> & {
  keywords?: string;
};

export type DeviceAction =
  | 'listenerSettings'
  | 'postingPermission'
  | 'exactSettings'
  | 'fullScreenSettings'
  | 'testAlarm'
  | 'testMessageAlert'
  | 'alertSoundSettings'
  | 'openSource';

export type UpdateAction = 'check' | 'start' | 'complete';
export type PlayStatus = 'available' | 'ready' | 'current' | 'downloading' | 'installing'
  | 'cancelled' | 'unlinked' | 'unsupported' | 'restricted' | 'failed';

export type PremiumAction = 'sync' | 'buy' | 'restore' | 'theme' | 'tone';
export type PremiumState = {
  owned: boolean;
  theme: 'sky' | 'mint' | 'lilac';
  tone: 'priority_ping' | 'aurora' | 'harbor';
  price: string;
  status: 'loading' | 'available' | 'unavailable' | 'checkout' | 'pending' | 'cancelled' | 'failed'
    | 'confirming' | 'notOwned' | 'owned' | 'restored';
};

declare class PriorityAlertsModule extends NativeModule<{
  onPremium: (state: PremiumState) => void;
  onChanged: () => void;
  onPlayUpdate: (event: { status: PlayStatus }) => void;
}> {
  premium(action: PremiumAction, value: string): Promise<void>;
  playUpdate(action: UpdateAction): Promise<PlayStatus>;
  reviewShown(): void;
  backendCommand(request: string): Promise<string>;
  getState(): Promise<DeviceState>;
  document(action:string):Promise<string>;
  storeAction(action: string, args: string): Promise<unknown>;
  deviceAction(action: DeviceAction, source: string | null): Promise<boolean>;
  pickReminderDate(initial: number): Promise<number | null>;
}

const nativeModule = requireOptionalNativeModule<PriorityAlertsModule>('PriorityAlerts');

function requireModule() {
  if (!nativeModule) {
    throw new Error('Priority Alerts needs its Android build to access notifications.');
  }
  return nativeModule;
}

function store<T>(action: string, args: Record<string, unknown> = {}) {
  return requireModule().storeAction(action, JSON.stringify(args)) as Promise<T>;
}

function sqliteReminderId(id: string): number | null {
  const match = /^sqlite-reminder:([1-9]\d*)$/.exec(id);
  if (!match) return null;
  const value = Number(match[1]);
  if (!Number.isSafeInteger(value)) throw new Error('Reminder ID is too large.');
  return value;
}

export const alerts = {
  premium: (action: PremiumAction, value: string) => requireModule().premium(action, value),
  onPremium: (callback: (state: PremiumState) => void) => nativeModule?.addListener('onPremium', callback),
  playUpdate: (action: UpdateAction) => requireModule().playUpdate(action),
  onPlayUpdate: (callback: (event: { status: PlayStatus }) => void) => nativeModule?.addListener('onPlayUpdate', callback),
  reviewShown: () => requireModule().reviewShown(),
  readReview: () => store<{ rating: number; comment: string }>('readReview'),
  saveReview: (rating: number, comment: string) => store<boolean>('saveReview', { rating, comment }),
  supported: Boolean(nativeModule),
  state: () => requireModule().getState(),
  document: (task:string) => requireModule().document(task),
  options: (changes:object) => store<boolean>('options',changes as Record<string,unknown>),
  bookmark: (id:number,flag:string) => store<boolean>('bookmark',{id,flag}),
  subscribe: (callback: () => void) => nativeModule?.addListener('onChanged', callback),
  device: (action: DeviceAction, source: string | null = null) => requireModule().deviceAction(action, source),
  pickReminderDate: (initial: number) => requireModule().pickReminderDate(initial),
  apps: () => store<WatchedApp[]>('apps'),
  history: (query: string, offset: number) => store<HistoryEntry[]>('history', { query, offset, limit: 50 }),
  reminders: () => store<ReminderItem[]>('reminders'),
  configure: (options: MonitorOptions) => store<boolean>('configure', options),
  clearHistory: () => store<boolean>('clearHistory'),
  deleteHistory: (id: number) => store<boolean>('deleteHistory', { id }),
  schedule: (draft: ReminderDraft) => store<{ exact?: boolean | null; pending?: boolean }>('saveReminder', draft),
  snooze: (id: number) => store<{ exact: boolean }>('snoozeReminder', { id }),
  complete: (id: number) => store<boolean>('finishReminder', { id }),
  deleteReminder: (id: number) => store<boolean>('deleteReminder', { id }),
  watchApps: (apps: WatchedApp[], allApps = false) =>
    backendCommand('watch.apps.set', { apps, all_apps: allApps }),
  watchedApps: () => backendCommand('watch.apps.get'),
  watchChats: (chats: WatchedChat[]) => backendCommand('watch.chats.set', { chats }),
  watchedChats: () => backendCommand('watch.chats.get'),
  followUps: () => backendCommand('followups.get'),
  saveFollowUp: async (item: Record<string, unknown>) => {
    const id = typeof item.id === 'string' ? sqliteReminderId(item.id) : null;
    if (id === null) return backendCommand('followups.upsert', { item });
    if (item.completed === true) {
      await store('finishReminder', { id });
    } else {
      if (typeof item.title !== 'string' ||
          (item.due_at_ms != null && (typeof item.due_at_ms !== 'number' || !Number.isSafeInteger(item.due_at_ms)))) {
        throw new Error('Follow Up title or time is invalid.');
      }
      await store('saveReminder', { id, title: item.title, due: item.due_at_ms ?? 0 });
    }
    return { saved: true };
  },
  deleteFollowUp: async (id: string) => {
    const reminderId = sqliteReminderId(id);
    if (reminderId === null) return backendCommand('followups.delete', { id });
    await store('deleteReminder', { id: reminderId });
    return { deleted: true };
  },
  clearFollowUps: async (ids: string[]) => {
    const sqliteIds = [...new Set(ids.map(sqliteReminderId).filter((id): id is number => id !== null))];
    const rustIds = [...new Set(ids.filter(id => sqliteReminderId(id) === null))];
    for (const id of sqliteIds) await store('deleteReminder', { id });
    const other = rustIds.length ? await backendCommand('followups.clear', { ids: rustIds }) as { deleted: number } : { deleted: 0 };
    return { deleted: sqliteIds.length + other.deleted };
  },
};

export async function backendCommand(command: string, args: Record<string, unknown> = {}) {
  const result = JSON.parse(await requireModule().backendCommand(JSON.stringify({
    version: 1, id: command + '-' + Date.now(), command, args,
  })));
  if (!result.ok) throw new Error(result.error?.message ?? 'Backend command failed.');
  return result.data;
}

export async function backendHealth(): Promise<{engine: string; version: string}> {
  const result = JSON.parse(await requireModule().backendCommand(JSON.stringify({version: 1, id: "health", command: "backend.health"})));
  if (!result.ok) throw new Error(result.error?.message ?? "Backend unavailable");
  return result.data;
}
