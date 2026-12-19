import { NativeModule, requireOptionalNativeModule } from 'expo';

export type DeviceState = {
  access: boolean;
  connected: boolean;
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
  outcome: 'saved' | 'matched' | 'alerted' | 'blocked';
};
export type ReminderItem = {
  id: number;
  title: string;
  source: string | null;
  due: number;
  loud: boolean;
  state: 'pending' | 'scheduled' | 'due' | 'done';
};
export type ReminderDraft = { title: string; due: number; loud: boolean; source?: string };
export type MonitorOptions = Partial<Pick<DeviceState, 'enabled' | 'allApps' | 'selected' | 'fullScreen'>> & {
  keywords?: string;
};

export type DeviceAction =
  | 'listenerSettings'
  | 'postingPermission'
  | 'exactSettings'
  | 'fullScreenSettings'
  | 'testAlarm'
  | 'openSource';

declare class PriorityAlertsModule extends NativeModule<{ onChanged: () => void }> {
  backendCommand(request: string): Promise<string>;
  getState(): Promise<DeviceState>;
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

export const alerts = {
  supported: Boolean(nativeModule),
  state: () => requireModule().getState(),
  subscribe: (callback: () => void) => nativeModule?.addListener('onChanged', callback),
  device: (action: DeviceAction, source: string | null = null) => requireModule().deviceAction(action, source),
  pickReminderDate: (initial: number) => requireModule().pickReminderDate(initial),
  apps: () => store<WatchedApp[]>('apps'),
  history: (query: string, offset: number) => store<HistoryEntry[]>('history', { query, offset, limit: 50 }),
  reminders: () => store<ReminderItem[]>('reminders'),
  configure: (options: MonitorOptions) => store<boolean>('configure', options),
  clearHistory: () => store<boolean>('clearHistory'),
  deleteHistory: (id: number) => store<boolean>('deleteHistory', { id }),
  schedule: (draft: ReminderDraft) => store<{ exact?: boolean; pending?: boolean }>('newReminder', draft),
  snooze: (id: number) => store<{ exact: boolean }>('snoozeReminder', { id }),
  complete: (id: number) => store<boolean>('finishReminder', { id }),
  deleteReminder: (id: number) => store<boolean>('deleteReminder', { id }),
  watchApps: (apps: WatchedApp[], allApps = false) =>
    backendCommand('watch.apps.set', { apps, all_apps: allApps }),
  watchedApps: () => backendCommand('watch.apps.get'),
  watchChats: (chats: WatchedChat[]) => backendCommand('watch.chats.set', { chats }),
  watchedChats: () => backendCommand('watch.chats.get'),
  followUps: () => backendCommand('followups.get'),
  saveFollowUp: (item: Record<string, unknown>) => backendCommand('followups.upsert', { item }),
  deleteFollowUp: (id: string) => backendCommand('followups.delete', { id }),
  clearFollowUps: (ids: string[]) => backendCommand('followups.clear', { ids }),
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
