import 'package:flutter/services.dart';

typedef Fields = Map<String, Object?>;

class DeviceState {
  DeviceState(Fields values)
    : access = values['access'] == true,
      connected = values['connected'] == true,
      posting = values['posting'] == true,
      reminderPosting = values['reminderPosting'] == true,
      exact = values['exact'] == true,
      fullScreen = values['fullScreen'] == true,
      fullScreenAllowed = values['fullScreenAllowed'] == true,
      enabled = values['enabled'] == true,
      allApps = values['allApps'] == true,
      showReminders = values['showReminders'] == true,
      keywords = List<String>.from(values['keywords'] as List? ?? const []),
      selected = Set<String>.from(values['selected'] as List? ?? const []);

  final bool access, connected, posting, reminderPosting, exact;
  final bool fullScreen, fullScreenAllowed, enabled, allApps, showReminders;
  final List<String> keywords;
  final Set<String> selected;
}

class HistoryEntry {
  HistoryEntry(Fields row)
    : id = row['id'] as int,
      source = row['source'] as String,
      app = row['app'] as String,
      title = row['title'] as String,
      body = row['body'] as String,
      received = DateTime.fromMillisecondsSinceEpoch(row['received'] as int),
      matched = row['matched'] as String?,
      outcome = row['outcome'] as String;

  final int id;
  final String source, app, title, body, outcome;
  final String? matched;
  final DateTime received;
}

class ReminderItem {
  ReminderItem(Fields row)
    : id = row['id'] as int,
      source = row['source'] as String?,
      title = row['title'] as String,
      due = DateTime.fromMillisecondsSinceEpoch(row['due'] as int),
      loud = row['loud'] == true,
      state = row['state'] as String;

  final int id;
  final String? source;
  final String title, state;
  final DateTime due;
  final bool loud;

  bool get done => state == 'done';
  bool get overdue => !done && (state == 'due' || !due.isAfter(DateTime.now()));
}

class InstalledApp {
  InstalledApp(Fields row)
    : package = row['package'] as String,
      name = row['name'] as String;

  final String package, name;
}

class NativeAlerts {
  const NativeAlerts();

  static const _methods = MethodChannel('priority_alerts/native');
  static const _events = EventChannel('priority_alerts/changes');

  Stream<dynamic> get changes => _events.receiveBroadcastStream();

  Future<T?> call<T>(String method, [Fields? arguments]) =>
      _methods.invokeMethod<T>(method, arguments);

  Future<DeviceState> state() async => DeviceState(
    await _methods.invokeMapMethod<String, Object?>('state') ?? {},
  );

  Future<List<HistoryEntry>> history(String query, int offset) async =>
      (await _rows('history', {
        'query': query,
        'offset': offset,
        'limit': 50,
      })).map(HistoryEntry.new).toList();

  Future<List<ReminderItem>> reminders() async =>
      (await _rows('reminders')).map(ReminderItem.new).toList();

  Future<List<InstalledApp>> apps() async =>
      (await _rows('apps')).map(InstalledApp.new).toList();

  Future<List<Fields>> _rows(String method, [Fields? arguments]) async =>
      (await _methods.invokeListMethod<Object?>(method, arguments) ?? const [])
          .map((row) => Map<String, Object?>.from(row as Map))
          .toList();
}
