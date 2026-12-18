import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import 'native.dart';
import 'sheets.dart';

const ink = Color(0xff172d24);
const leaf = Color(0xff285d4d);
const paper = Color(0xfff3f5ef);
const lime = Color(0xffd9ef88);

void main() => runApp(const PriorityAlertsApp());

class PriorityAlertsApp extends StatelessWidget {
  const PriorityAlertsApp({super.key});

  @override
  Widget build(BuildContext context) {
    final colors = ColorScheme.fromSeed(seedColor: leaf);
    return MaterialApp(
      title: 'Priority Alerts',
      debugShowCheckedModeBanner: false,
      theme: ThemeData(
        colorScheme: colors,
        scaffoldBackgroundColor: paper,
        useMaterial3: true,
        navigationBarTheme: const NavigationBarThemeData(
          backgroundColor: Colors.white,
          indicatorColor: Color(0xffdcebe0),
        ),
        appBarTheme: const AppBarTheme(
          backgroundColor: paper,
          foregroundColor: ink,
          surfaceTintColor: Colors.transparent,
        ),
        inputDecorationTheme: InputDecorationTheme(
          filled: true,
          fillColor: Colors.white,
          border: OutlineInputBorder(
            borderRadius: BorderRadius.circular(16),
            borderSide: BorderSide.none,
          ),
        ),
      ),
      home: const Dashboard(),
    );
  }
}

class Dashboard extends StatefulWidget {
  const Dashboard({super.key});

  @override
  State<Dashboard> createState() => _DashboardState();
}

class _DashboardState extends State<Dashboard> with WidgetsBindingObserver {
  final _native = const NativeAlerts();
  final _search = TextEditingController();
  StreamSubscription<dynamic>? _subscription;
  Timer? _refreshTimer;
  DeviceState? _state;
  List<HistoryEntry> _history = [];
  List<ReminderItem> _reminders = [];
  String? _failure;
  int _tab = 0;
  int _page = 0;
  int _request = 0;
  bool _configuring = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _subscription = _native.changes.listen(
      (_) => _queueRefresh(),
      onError: (Object _) {},
    );
    unawaited(_refresh());
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) _queueRefresh();
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _subscription?.cancel();
    _refreshTimer?.cancel();
    _search.dispose();
    super.dispose();
  }

  void _queueRefresh() {
    _refreshTimer?.cancel();
    _refreshTimer = Timer(const Duration(milliseconds: 180), _refresh);
  }

  Future<void> _refresh() async {
    final request = ++_request;
    try {
      final state = await _native.state();
      if (!mounted || request != _request) return;
      setState(() {
        _state = state;
        if (state.showReminders) _tab = 2;
      });
      final results = await Future.wait([
        _native.history(_search.text, _page * 50),
        _native.reminders(),
      ]);
      if (!mounted || request != _request) return;
      setState(() {
        _history = results[0] as List<HistoryEntry>;
        _reminders = results[1] as List<ReminderItem>;
        _failure = null;
      });
    } catch (error) {
      if (!mounted || request != _request) return;
      setState(
        () => _failure = _message(error, 'Could not load Priority Alerts.'),
      );
    }
  }

  String _message(Object error, String fallback) =>
      error is PlatformException ? error.message ?? fallback : fallback;

  void _notice(String text) {
    if (!mounted) return;
    final messenger = ScaffoldMessenger.of(context);
    messenger.hideCurrentSnackBar();
    messenger.showSnackBar(SnackBar(content: Text(text)));
  }

  Future<void> _action(String method, [Fields? args]) async {
    try {
      final result = await _native.call<Object>(method, args);
      if (result == false && method == 'openSource') {
        _notice('Android could not open the source app.');
      }
      if (result is Map && result['exact'] is bool) {
        _notice(
          result['exact'] == true
              ? 'Reminder scheduled.'
              : 'Reminder scheduled. Android may deliver it late.',
        );
      }
      if (mounted) unawaited(_refresh());
    } catch (error) {
      _notice(_message(error, 'Could not complete this action.'));
    }
  }

  Future<void> _configure(Fields values) async {
    if (_configuring) return;
    setState(() => _configuring = true);
    try {
      await _native.call<bool>('configure', values);
      if (mounted) await _refresh();
    } catch (error) {
      _notice(_message(error, 'Could not save your settings.'));
    } finally {
      if (mounted) setState(() => _configuring = false);
    }
  }

  Future<void> _selectApps(DeviceState state) async {
    final selection = await showModalBottomSheet<AppSelection>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      showDragHandle: true,
      builder: (_) => AppPicker(
        load: _native.apps,
        selection: AppSelection(state.allApps, state.selected),
      ),
    );
    if (!mounted || selection == null) return;
    final hasSelection = selection.all || selection.packages.isNotEmpty;
    await _configure({
      'allApps': selection.all,
      'selected': selection.packages.toList(),
      'enabled':
          hasSelection &&
          (state.enabled || (!state.allApps && state.selected.isEmpty)),
    });
  }

  Future<void> _editKeywords(DeviceState state) async {
    final value = await showModalBottomSheet<String>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      showDragHandle: true,
      builder: (_) => KeywordsEditor(keywords: state.keywords),
    );
    if (mounted && value != null) await _configure({'keywords': value});
  }

  Future<void> _newReminder([HistoryEntry? entry]) async {
    final draft = await showModalBottomSheet<ReminderDraft>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      showDragHandle: true,
      builder: (_) => ReminderEditor(
        exact: _state?.exact ?? false,
        canNotify: entry == null
            ? _state?.reminderPosting ?? false
            : (_state?.reminderPosting ?? false) || (_state?.posting ?? false),
        title: entry == null ? '' : 'Reply in ${entry.app}',
      ),
    );
    if (!mounted || draft == null) return;
    await _action('newReminder', {
      'title': draft.title,
      'due': draft.due.millisecondsSinceEpoch,
      'loud': draft.loud,
      'source': entry?.source,
    });
  }

  Future<void> _clearHistory() async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (dialog) => AlertDialog(
        title: const Text('Clear saved history?'),
        content: const Text(
          'This deletes captured notifications. Your reminders stay scheduled.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(dialog, false),
            child: const Text('Cancel'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(dialog, true),
            child: const Text('Clear history'),
          ),
        ],
      ),
    );
    if (confirmed == true && mounted) {
      _page = 0;
      await _action('clearHistory');
    }
  }

  void _historyDetails(HistoryEntry item) {
    showModalBottomSheet<void>(
      context: context,
      showDragHandle: true,
      isScrollControlled: true,
      useSafeArea: true,
      builder: (sheet) => SafeArea(
        child: SingleChildScrollView(
          padding: const EdgeInsets.fromLTRB(24, 0, 24, 28),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text('${item.app}  ·  ${dateLabel(sheet, item.received)}'),
              const SizedBox(height: 10),
              Text(
                item.title.isEmpty ? 'Notification' : item.title,
                style: Theme.of(sheet).textTheme.headlineSmall,
              ),
              if (item.body.isNotEmpty)
                Padding(
                  padding: const EdgeInsets.symmetric(vertical: 16),
                  child: SelectableText(item.body),
                ),
              if (item.matched case final word?) ...[
                Text(
                  item.outcome == 'alerted'
                      ? 'Matched “$word” · alert posted'
                      : 'Matched “$word” · alert unavailable',
                ),
                const SizedBox(height: 12),
              ],
              FilledButton.icon(
                onPressed: () {
                  Navigator.pop(sheet);
                  _newReminder(item);
                },
                icon: const Icon(Icons.alarm_add_outlined),
                label: const Text('Remind later'),
              ),
              TextButton(
                onPressed: () {
                  Navigator.pop(sheet);
                  _action('openSource', {'source': item.source});
                },
                child: const Text('Open source app'),
              ),
              TextButton(
                onPressed: () {
                  Navigator.pop(sheet);
                  _action('deleteHistory', {'id': item.id});
                },
                child: const Text('Delete entry'),
              ),
            ],
          ),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    const titles = ['Priority Alerts', 'History', 'Reminders'];
    final current = _state;
    return Scaffold(
      appBar: AppBar(
        title: Text(
          titles[_tab],
          style: const TextStyle(fontWeight: FontWeight.w800),
        ),
        actions: [
          if (_tab == 1 && _history.isNotEmpty)
            PopupMenuButton<String>(
              onSelected: (_) => _clearHistory(),
              itemBuilder: (_) => const [
                PopupMenuItem(value: 'clear', child: Text('Clear history')),
              ],
            ),
          if (_tab == 0)
            IconButton(
              onPressed: () => showAboutDialog(
                context: context,
                applicationName: 'Priority Alerts',
                applicationVersion: '0.1.0',
                children: const [
                  Text(
                    'Captured notifications and reminders stay on this phone. Android may hide sensitive notification text.',
                  ),
                ],
              ),
              tooltip: 'About Priority Alerts',
              icon: const Icon(Icons.info_outline),
            ),
        ],
      ),
      bottomNavigationBar: NavigationBar(
        selectedIndex: _tab,
        onDestinationSelected: (tab) => setState(() => _tab = tab),
        destinations: const [
          NavigationDestination(
            icon: Icon(Icons.bolt_outlined),
            selectedIcon: Icon(Icons.bolt),
            label: 'Monitor',
          ),
          NavigationDestination(
            icon: Icon(Icons.history_outlined),
            label: 'History',
          ),
          NavigationDestination(
            icon: Icon(Icons.alarm_outlined),
            label: 'Reminders',
          ),
        ],
      ),
      floatingActionButton: _tab == 2 && current != null
          ? FloatingActionButton.extended(
              onPressed: () => _newReminder(),
              icon: const Icon(Icons.add),
              label: const Text('Reminder'),
            )
          : null,
      body: SafeArea(
        bottom: false,
        child: current == null
            ? Center(
                child: _failure == null
                    ? const CircularProgressIndicator()
                    : TextButton(
                        onPressed: _refresh,
                        child: Text('$_failure Tap to retry.'),
                      ),
              )
            : RefreshIndicator(
                onRefresh: _refresh,
                child: switch (_tab) {
                  1 => _historyView(),
                  2 => _reminderView(),
                  _ => _monitor(current),
                },
              ),
      ),
    );
  }

  Widget _monitor(DeviceState current) {
    final watching = current.enabled && current.connected && current.access;
    final configured = current.allApps || current.selected.isNotEmpty;
    final summary = current.allApps
        ? 'All eligible notifications'
        : current.selected.isEmpty
        ? 'Choose which apps to monitor'
        : '${current.selected.length} selected';
    return _list('monitor', [
      Container(
        decoration: BoxDecoration(
          color: ink,
          borderRadius: BorderRadius.circular(26),
        ),
        padding: const EdgeInsets.all(23),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                const Icon(Icons.bolt, color: lime, size: 26),
                const SizedBox(width: 8),
                Text(
                  watching ? 'MONITORING' : 'MONITOR',
                  style: const TextStyle(
                    color: lime,
                    letterSpacing: 2,
                    fontWeight: FontWeight.w800,
                    fontSize: 12,
                  ),
                ),
                const Spacer(),
                Switch(
                  value: current.enabled,
                  activeThumbColor: ink,
                  activeTrackColor: lime,
                  onChanged: _configuring
                      ? null
                      : (enabled) {
                          if (enabled && !configured) {
                            _selectApps(current);
                          } else {
                            _configure({'enabled': enabled});
                          }
                        },
                ),
              ],
            ),
            const SizedBox(height: 13),
            Text(
              watching
                  ? 'Monitoring is on'
                  : !current.access
                  ? 'Set up notification access'
                  : current.enabled
                  ? 'Connecting to Android'
                  : 'Monitoring is paused',
              style: const TextStyle(
                color: Colors.white,
                fontSize: 27,
                height: 1.12,
                fontWeight: FontWeight.w800,
              ),
            ),
            const SizedBox(height: 10),
            Text(
              watching
                  ? summary
                  : !current.access
                  ? 'Android shares incoming notifications after you grant access. Only watched notifications are saved on this phone.'
                  : current.enabled
                  ? 'Allow Android a moment to connect. Check Notification Access if monitoring stays off.'
                  : 'Turn on monitoring to save incoming notifications and alert on your keywords.',
              style: const TextStyle(color: Color(0xffd4e7db), height: 1.4),
            ),
            if (!current.access || (current.enabled && !current.connected)) ...[
              const SizedBox(height: 16),
              FilledButton(
                style: FilledButton.styleFrom(
                  backgroundColor: lime,
                  foregroundColor: ink,
                ),
                onPressed: () => _action('listenerSettings'),
                child: Text(
                  current.access ? 'Check access' : 'Allow notification access',
                ),
              ),
            ],
          ],
        ),
      ),
      const SectionLabel('Monitoring'),
      Surface(
        children: [
          ListTile(
            leading: const Icon(Icons.apps_outlined),
            title: const Text('Watched apps'),
            subtitle: Text(summary),
            trailing: const Icon(Icons.chevron_right),
            onTap: () => _selectApps(current),
          ),
          const Divider(height: 1, indent: 58),
          ListTile(
            leading: const Icon(Icons.manage_search_outlined),
            title: const Text('Urgent keywords'),
            subtitle: Text(
              current.keywords.isEmpty
                  ? 'History only'
                  : current.keywords.join(' · '),
              maxLines: 2,
              overflow: TextOverflow.ellipsis,
            ),
            trailing: const Icon(Icons.chevron_right),
            onTap: () => _editKeywords(current),
          ),
        ],
      ),
      const SectionLabel('Alert settings'),
      Surface(
        children: [
          ListTile(
            leading: Icon(
              current.posting && current.reminderPosting
                  ? Icons.notifications_active_outlined
                  : Icons.notifications_off_outlined,
            ),
            title: const Text('Android notifications'),
            subtitle: Text(
              current.posting && current.reminderPosting
                  ? 'Allowed'
                  : 'Allow alarms and reminders to display',
            ),
            trailing: const Icon(Icons.open_in_new, size: 19),
            onTap: () => _action('postingPermission'),
          ),
          const Divider(height: 1, indent: 58),
          SwitchListTile(
            secondary: const Icon(Icons.lock_clock_outlined),
            title: const Text('Full-screen alarm'),
            subtitle: Text(
              current.fullScreen && !current.fullScreenAllowed
                  ? 'Android access required'
                  : 'When supported on the lock screen',
            ),
            value: current.fullScreen,
            onChanged: _configuring
                ? null
                : (value) async {
                    await _configure({'fullScreen': value});
                    if (value && !current.fullScreenAllowed && mounted)
                      await _action('fullScreenSettings');
                  },
          ),
          if (current.fullScreen && !current.fullScreenAllowed)
            ListTile(
              title: const Text('Allow full-screen alerts'),
              trailing: const Icon(Icons.open_in_new, size: 19),
              onTap: () => _action('fullScreenSettings'),
            ),
          const Divider(height: 1, indent: 58),
          ListTile(
            leading: const Icon(Icons.timer_outlined),
            title: const Text('Exact reminders'),
            subtitle: Text(
              current.exact
                  ? 'Allowed'
                  : 'Without access, reminders may be delayed',
            ),
            trailing: const Icon(Icons.open_in_new, size: 19),
            onTap: () => _action('exactSettings'),
          ),
        ],
      ),
      const SizedBox(height: 14),
      OutlinedButton.icon(
        onPressed: () => _action('testAlarm'),
        icon: const Icon(Icons.volume_up_outlined),
        label: const Text('Test alarm sound'),
      ),
    ]);
  }

  Widget _historyView() {
    return _list('history', [
      TextField(
        controller: _search,
        onChanged: (_) {
          _page = 0;
          _queueRefresh();
        },
        decoration: const InputDecoration(
          prefixIcon: Icon(Icons.search),
          hintText: 'Search messages or apps',
        ),
      ),
      const SizedBox(height: 8),
      const Text(
        'Saved on this phone for up to 7 days.',
        style: TextStyle(color: leaf),
      ),
      const SizedBox(height: 13),
      if (_history.isEmpty)
        EmptyPanel(
          icon: Icons.history,
          title: 'No notifications found',
          detail: _search.text.isEmpty
              ? 'New notifications from watched apps will appear here.'
              : 'Try another search or return to the first page.',
        ),
      for (final item in _history) ...[
        Surface(
          children: [
            ListTile(
              contentPadding: const EdgeInsets.symmetric(
                vertical: 6,
                horizontal: 14,
              ),
              leading: CircleAvatar(
                backgroundColor: item.matched == null
                    ? const Color(0xffe4ede5)
                    : lime,
                foregroundColor: ink,
                child: Icon(
                  item.matched == null
                      ? Icons.notifications_outlined
                      : Icons.bolt,
                  size: 21,
                ),
              ),
              title: Text(
                item.title.isEmpty ? item.app : item.title,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: const TextStyle(fontWeight: FontWeight.w700),
              ),
              subtitle: Text(
                [
                  '${item.app}  ·  ${dateLabel(context, item.received)}',
                  if (item.body.isNotEmpty) item.body,
                  if (item.outcome == 'blocked') 'Alerts blocked',
                ].join('\n'),
                maxLines: 3,
                overflow: TextOverflow.ellipsis,
              ),
              trailing: const Icon(Icons.chevron_right),
              onTap: () => _historyDetails(item),
            ),
          ],
        ),
        const SizedBox(height: 8),
      ],
      if (_page > 0 || _history.length == 50)
        Row(
          mainAxisAlignment: MainAxisAlignment.spaceBetween,
          children: [
            TextButton(
              onPressed: _page == 0
                  ? null
                  : () {
                      _page--;
                      _refresh();
                    },
              child: const Text('Previous'),
            ),
            Text('Page ${_page + 1}'),
            TextButton(
              onPressed: _history.length < 50 || _page >= 39
                  ? null
                  : () {
                      _page++;
                      _refresh();
                    },
              child: const Text('Next'),
            ),
          ],
        ),
    ]);
  }

  Widget _reminderView() {
    return _list('reminders', [
      if ((_state?.reminderPosting == false) || (_state?.posting == false)) ...[
        Surface(
          children: [
            ListTile(
              leading: const Icon(Icons.notifications_off_outlined),
              title: const Text('Allow reminder alerts'),
              subtitle: const Text('Check Android’s notification settings.'),
              onTap: () => _action('postingPermission'),
            ),
          ],
        ),
        const SizedBox(height: 14),
      ],
      if (_reminders.isEmpty)
        const EmptyPanel(
          icon: Icons.alarm_add_outlined,
          title: 'No reminders yet',
          detail:
              'Create one here or open a saved notification and tap Remind later.',
        ),
      for (final item in _reminders) ...[
        Surface(
          children: [
            ListTile(
              leading: Icon(
                item.done
                    ? Icons.check_circle_outline
                    : item.loud
                    ? Icons.alarm
                    : Icons.schedule,
              ),
              title: Text(
                item.title,
                style: const TextStyle(fontWeight: FontWeight.w700),
              ),
              subtitle: Text(
                '${item.done
                    ? 'Done'
                    : item.overdue
                    ? 'Due'
                    : 'Scheduled'}  ·  ${dateLabel(context, item.due)}',
              ),
              trailing: PopupMenuButton<String>(
                onSelected: (method) => _action(method, {'id': item.id}),
                itemBuilder: (_) => [
                  if (!item.done) ...const [
                    PopupMenuItem(
                      value: 'finishReminder',
                      child: Text('Mark done'),
                    ),
                    PopupMenuItem(
                      value: 'snoozeReminder',
                      child: Text('Remind in 5 minutes'),
                    ),
                  ],
                  const PopupMenuItem(
                    value: 'deleteReminder',
                    child: Text('Delete'),
                  ),
                ],
              ),
            ),
          ],
        ),
        const SizedBox(height: 8),
      ],
      const SizedBox(height: 76),
    ]);
  }

  ListView _list(String key, List<Widget> children) => ListView(
    key: PageStorageKey(key),
    physics: const AlwaysScrollableScrollPhysics(),
    keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
    padding: const EdgeInsets.fromLTRB(16, 8, 16, 22),
    children: [
      if (_failure != null)
        TextButton(onPressed: _refresh, child: Text('$_failure Retry')),
      ...children,
    ],
  );
}

class Surface extends StatelessWidget {
  const Surface({super.key, required this.children});
  final List<Widget> children;

  @override
  Widget build(BuildContext context) => Material(
    color: Colors.white,
    borderRadius: BorderRadius.circular(19),
    clipBehavior: Clip.antiAlias,
    child: Column(children: children),
  );
}

class SectionLabel extends StatelessWidget {
  const SectionLabel(this.label, {super.key});
  final String label;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.fromLTRB(4, 21, 4, 9),
    child: Text(
      label,
      style: const TextStyle(
        fontSize: 16,
        color: ink,
        fontWeight: FontWeight.w800,
      ),
    ),
  );
}

class EmptyPanel extends StatelessWidget {
  const EmptyPanel({
    super.key,
    required this.icon,
    required this.title,
    required this.detail,
  });
  final IconData icon;
  final String title, detail;

  @override
  Widget build(BuildContext context) => Surface(
    children: [
      Padding(
        padding: const EdgeInsets.all(26),
        child: Column(
          children: [
            Icon(icon, color: leaf, size: 31),
            const SizedBox(height: 14),
            Text(
              title,
              style: Theme.of(
                context,
              ).textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w800),
            ),
            const SizedBox(height: 6),
            Text(detail, textAlign: TextAlign.center),
          ],
        ),
      ),
    ],
  );
}
