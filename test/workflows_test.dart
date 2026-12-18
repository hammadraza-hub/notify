import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:priority_alerts/main.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  const channel = MethodChannel('priority_alerts/native');
  const events = MethodChannel('priority_alerts/changes');
  final messenger =
      TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger;

  late Map<String, Object?> state;
  late List<Map<String, Object?>> history;
  late List<MethodCall> calls;

  setUp(() {
    state = {
      'access': true,
      'connected': true,
      'posting': true,
      'reminderPosting': true,
      'exact': true,
      'enabled': false,
      'selected': <String>[],
      'keywords': ['urgent'],
    };
    history = [];
    calls = [];
    messenger.setMockMethodCallHandler(events, (_) async => null);
    messenger.setMockMethodCallHandler(channel, (call) async {
      calls.add(call);
      switch (call.method) {
        case 'state':
          return state;
        case 'apps':
          return [
            {'package': 'test.sender', 'name': 'Test Sender'},
          ];
        case 'history':
          return history;
        case 'reminders':
          return [];
        case 'configure':
          state.addAll(Map<String, Object?>.from(call.arguments as Map));
          return true;
        case 'newReminder':
          return {'exact': true};
      }
      return true;
    });
  });

  tearDown(() {
    messenger.setMockMethodCallHandler(channel, null);
    messenger.setMockMethodCallHandler(events, null);
  });

  Future<void> launch(WidgetTester tester) async {
    await tester.binding.setSurfaceSize(const Size(430, 900));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    await tester.pumpWidget(const PriorityAlertsApp());
    await tester.pumpAndSettle();
  }

  testWidgets('selecting an app starts monitoring and persists its package', (
    tester,
  ) async {
    await launch(tester);
    expect(find.text('Monitoring is paused'), findsOneWidget);
    await tester.tap(find.text('Watched apps'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Test Sender'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Save selection (1)'));
    await tester.pumpAndSettle();

    final config = calls.lastWhere((call) => call.method == 'configure');
    expect(config.arguments, containsPair('selected', ['test.sender']));
    expect(config.arguments, containsPair('allApps', false));
    expect(config.arguments, containsPair('enabled', true));
    expect(find.text('Monitoring is on'), findsOneWidget);
  });

  testWidgets('a saved notification can schedule an alarm reminder', (
    tester,
  ) async {
    final now = DateTime.now();
    history = [
      {
        'id': 1,
        'source': 'test.sender',
        'app': 'Test Sender',
        'title': 'Client',
        'body': 'This is urgent.',
        'received': now.millisecondsSinceEpoch,
        'matched': 'urgent',
        'outcome': 'alerted',
      },
    ];
    await launch(tester);
    await tester.tap(find.text('History'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Client'));
    await tester.pumpAndSettle();
    expect(find.text('This is urgent.'), findsOneWidget);
    await tester.tap(find.text('Remind later'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Use alarm sound'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Schedule reminder'));
    await tester.pumpAndSettle();

    final request = calls.lastWhere((call) => call.method == 'newReminder');
    expect(request.arguments, containsPair('source', 'test.sender'));
    expect(request.arguments, containsPair('title', 'Reply in Test Sender'));
    expect(request.arguments, containsPair('loud', true));
    expect(request.arguments['due'], greaterThan(now.millisecondsSinceEpoch));
    expect(find.text('Reminder scheduled.'), findsOneWidget);
  });
}
