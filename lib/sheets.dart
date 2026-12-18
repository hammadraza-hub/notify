import 'dart:math' as math;

import 'package:flutter/material.dart';

import 'native.dart';

String dateLabel(BuildContext context, DateTime time) {
  final loc = MaterialLocalizations.of(context);
  return '${loc.formatShortDate(time)} · ${loc.formatTimeOfDay(TimeOfDay.fromDateTime(time))}';
}

class AppSelection {
  const AppSelection(this.all, this.packages);
  final bool all;
  final Set<String> packages;
}

class AppPicker extends StatefulWidget {
  const AppPicker({super.key, required this.selection, required this.load});
  final AppSelection selection;
  final Future<List<InstalledApp>> Function() load;

  @override
  State<AppPicker> createState() => _AppPickerState();
}

class _AppPickerState extends State<AppPicker> {
  late final Set<String> _packages;
  late bool _all;
  late Future<List<InstalledApp>> _apps;
  String _query = '';

  @override
  void initState() {
    super.initState();
    _all = widget.selection.all;
    _packages = {...widget.selection.packages};
    _apps = widget.load();
  }

  @override
  Widget build(BuildContext context) {
    final inset = MediaQuery.viewInsetsOf(context).bottom;
    final height = math.min(
      640.0,
      math.max(250.0, MediaQuery.sizeOf(context).height - inset - 150),
    );
    return Padding(
      padding: EdgeInsets.only(bottom: inset),
      child: SizedBox(
        height: height,
        child: Padding(
          padding: const EdgeInsets.fromLTRB(20, 0, 20, 14),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text(
                'Watched apps',
                style: Theme.of(context).textTheme.headlineSmall,
              ),
              SwitchListTile(
                contentPadding: EdgeInsets.zero,
                title: const Text('Watch all eligible apps'),
                subtitle: const Text(
                  'Save every available notification from other apps.',
                ),
                value: _all,
                onChanged: (value) => setState(() => _all = value),
              ),
              if (!_all)
                TextField(
                  onChanged: (query) =>
                      setState(() => _query = query.trim().toLowerCase()),
                  decoration: const InputDecoration(
                    hintText: 'Find an installed app',
                    prefixIcon: Icon(Icons.search),
                  ),
                ),
              Expanded(
                child: _all
                    ? const Center(
                        child: Text(
                          'New notifications from installed apps can be saved and checked against your keywords.',
                          textAlign: TextAlign.center,
                        ),
                      )
                    : FutureBuilder<List<InstalledApp>>(
                        future: _apps,
                        builder: (context, snapshot) {
                          if (snapshot.hasError) {
                            return Center(
                              child: TextButton(
                                onPressed: () =>
                                    setState(() => _apps = widget.load()),
                                child: const Text('Could not load apps. Retry'),
                              ),
                            );
                          }
                          if (!snapshot.hasData) {
                            return const Center(
                              child: CircularProgressIndicator(),
                            );
                          }
                          final visible = snapshot.data!
                              .where(
                                (app) =>
                                    app.name.toLowerCase().contains(_query) ||
                                    app.package.toLowerCase().contains(_query),
                              )
                              .toList();
                          if (visible.isEmpty)
                            return const Center(
                              child: Text('No matching apps'),
                            );
                          return ListView.builder(
                            keyboardDismissBehavior:
                                ScrollViewKeyboardDismissBehavior.onDrag,
                            itemCount: visible.length,
                            itemBuilder: (context, index) {
                              final app = visible[index];
                              return CheckboxListTile(
                                contentPadding: EdgeInsets.zero,
                                controlAffinity:
                                    ListTileControlAffinity.leading,
                                title: Text(app.name),
                                subtitle: Text(
                                  app.package,
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                ),
                                value: _packages.contains(app.package),
                                onChanged: (picked) => setState(() {
                                  if (picked == true) {
                                    _packages.add(app.package);
                                  } else {
                                    _packages.remove(app.package);
                                  }
                                }),
                              );
                            },
                          );
                        },
                      ),
              ),
              FilledButton(
                onPressed: () =>
                    Navigator.pop(context, AppSelection(_all, _packages)),
                child: Text(
                  _all
                      ? 'Watch all apps'
                      : 'Save selection (${_packages.length})',
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class KeywordsEditor extends StatefulWidget {
  const KeywordsEditor({super.key, required this.keywords});
  final List<String> keywords;

  @override
  State<KeywordsEditor> createState() => _KeywordsEditorState();
}

class _KeywordsEditorState extends State<KeywordsEditor> {
  late final TextEditingController _input;
  String? _error;

  @override
  void initState() {
    super.initState();
    _input = TextEditingController(text: widget.keywords.join(', '));
  }

  @override
  void dispose() {
    _input.dispose();
    super.dispose();
  }

  void _save() {
    final words = _input.text
        .split(RegExp(r'[,\n]'))
        .map((e) => e.trim())
        .where((e) => e.isNotEmpty)
        .toSet();
    if (words.length > 25 || words.any((word) => word.length > 80)) {
      setState(
        () => _error =
            'Use up to 25 words or phrases, each 80 characters or shorter.',
      );
      return;
    }
    Navigator.pop(context, words.join(', '));
  }

  @override
  Widget build(BuildContext context) => EntrySheet(
    children: [
      Text('Urgent keywords', style: Theme.of(context).textTheme.headlineSmall),
      const SizedBox(height: 8),
      const Text(
        'Separate words or phrases with commas. A match triggers an alert. Leave blank for History only.',
      ),
      const SizedBox(height: 14),
      TextField(
        controller: _input,
        minLines: 2,
        maxLines: 4,
        autofocus: true,
        decoration: InputDecoration(
          labelText: 'Words or phrases',
          hintText: 'urgent, asap, emergency',
          errorText: _error,
        ),
      ),
      const SizedBox(height: 13),
      FilledButton(onPressed: _save, child: const Text('Save keywords')),
    ],
  );
}

class ReminderDraft {
  const ReminderDraft(this.title, this.due, this.loud);
  final String title;
  final DateTime due;
  final bool loud;
}

class ReminderEditor extends StatefulWidget {
  const ReminderEditor({
    super.key,
    required this.exact,
    required this.canNotify,
    required this.title,
  });
  final bool exact, canNotify;
  final String title;

  @override
  State<ReminderEditor> createState() => _ReminderEditorState();
}

class _ReminderEditorState extends State<ReminderEditor> {
  late final TextEditingController _title;
  int _minutes = 15;
  DateTime? _custom;
  bool _loud = false;
  String? _error;
  String? _timeError;

  @override
  void initState() {
    super.initState();
    _title = TextEditingController(text: widget.title);
  }

  @override
  void dispose() {
    _title.dispose();
    super.dispose();
  }

  Future<void> _pickTime() async {
    final now = DateTime.now();
    final date = await showDatePicker(
      context: context,
      firstDate: now,
      initialDate: _custom ?? now,
      lastDate: now.add(const Duration(days: 365)),
    );
    if (date == null || !mounted) return;
    final time = await showTimePicker(
      context: context,
      initialTime: TimeOfDay.fromDateTime(
        _custom ?? now.add(const Duration(minutes: 15)),
      ),
    );
    if (time == null || !mounted) return;
    setState(() {
      _custom = DateTime(
        date.year,
        date.month,
        date.day,
        time.hour,
        time.minute,
      );
      _timeError = null;
    });
  }

  void _save() {
    final title = _title.text.trim();
    final now = DateTime.now();
    final due = _custom ?? now.add(Duration(minutes: _minutes));
    setState(() {
      _error = title.isEmpty ? 'Enter a reminder name' : null;
      _timeError = !due.isAfter(now) ? 'Choose a time in the future' : null;
    });
    if (_error != null || _timeError != null) return;
    Navigator.pop(context, ReminderDraft(title, due, _loud));
  }

  @override
  Widget build(BuildContext context) => EntrySheet(
    children: [
      Text('New reminder', style: Theme.of(context).textTheme.headlineSmall),
      const SizedBox(height: 12),
      TextField(
        controller: _title,
        maxLength: 160,
        decoration: InputDecoration(
          labelText: 'Name',
          hintText: 'Reply to the client',
          errorText: _error,
        ),
      ),
      const SizedBox(height: 8),
      Wrap(
        spacing: 7,
        runSpacing: 4,
        children: [
          for (final option in const [1, 15, 60])
            ChoiceChip(
              label: Text(option == 60 ? '1 hour' : '$option min'),
              selected: _custom == null && _minutes == option,
              onSelected: (_) => setState(() {
                _custom = null;
                _minutes = option;
                _timeError = null;
              }),
            ),
          ActionChip(
            avatar: const Icon(Icons.event_outlined, size: 18),
            label: Text(
              _custom == null ? 'Custom' : dateLabel(context, _custom!),
            ),
            onPressed: _pickTime,
          ),
        ],
      ),
      if (_timeError != null)
        Text(
          _timeError!,
          style: TextStyle(color: Theme.of(context).colorScheme.error),
        ),
      SwitchListTile(
        contentPadding: EdgeInsets.zero,
        title: const Text('Use alarm sound'),
        subtitle: const Text('Otherwise use a normal reminder notification.'),
        value: _loud,
        onChanged: (value) => setState(() => _loud = value),
      ),
      if (!widget.exact)
        const Padding(
          padding: EdgeInsets.only(bottom: 10),
          child: Text(
            'Android may deliver this reminder late. Enable Exact reminders in Monitor for precise delivery.',
          ),
        ),
      if (!widget.canNotify)
        const Padding(
          padding: EdgeInsets.only(bottom: 10),
          child: Text(
            'Allow Android notifications to receive the reminder alert.',
          ),
        ),
      const SizedBox(height: 7),
      FilledButton(onPressed: _save, child: const Text('Schedule reminder')),
    ],
  );
}

class EntrySheet extends StatelessWidget {
  const EntrySheet({super.key, required this.children});
  final List<Widget> children;

  @override
  Widget build(BuildContext context) => Padding(
    padding: EdgeInsets.only(bottom: MediaQuery.viewInsetsOf(context).bottom),
    child: SafeArea(
      child: SingleChildScrollView(
        padding: const EdgeInsets.fromLTRB(22, 0, 22, 22),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: children,
        ),
      ),
    ),
  );
}
