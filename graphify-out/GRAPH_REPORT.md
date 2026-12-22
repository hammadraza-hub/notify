# Graph Report - priority-alerts  (2026-12-22)

## Corpus Check
- cluster-only mode — file stats not available

## Summary
- 600 nodes · 1371 edges · 32 communities (17 shown, 15 thin omitted)
- Extraction: 97% EXTRACTED · 3% INFERRED · 0% AMBIGUOUS · INFERRED: 38 edges (avg confidence: 0.85)
- Token cost: 0 input · 0 output

## Community Hubs (Navigation)
- Alerts.kt
- Options
- package.json
- lib.rs
- LocalStore
- App.tsx
- PremiumBilling
- PlayUpdates.kt
- RingingActivity.kt
- ui.tsx
- Text
- MainActivity.kt
- SettingsPanel.tsx
- MainApplication.kt
- Dashboard
- AppIconView.kt
- .syncFollowUps
- Monitor
- PriorityAlertsModule
- expo
- Props
- tsconfig.json
- priority-alerts/package.json
- nativewind-env.d.ts
- priority_backend

## God Nodes (most connected - your core abstractions)
1. `Dashboard()` - 40 edges
2. `Text()` - 35 edges
3. `Icon()` - 26 edges
4. `LocalStore` - 24 edges
5. `Button()` - 23 edges
6. `SettingsPanel()` - 22 edges
7. `Options` - 21 edges
8. `Card()` - 19 edges
9. `Monitor()` - 19 edges
10. `Sheet()` - 19 edges

## Surprising Connections (you probably didn't know these)
- `PriorityAlertsModule` --calls--> `PlayUpdates`  [INFERRED]
  modules/priority-alerts/android/src/main/java/com/priorityalerts/mobile/PriorityAlertsModule.kt → modules/priority-alerts/android/src/main/java/com/priorityalerts/mobile/PlayUpdates.kt
- `PriorityAlertsModule` --calls--> `PremiumBilling`  [INFERRED]
  modules/priority-alerts/android/src/main/java/com/priorityalerts/mobile/PriorityAlertsModule.kt → modules/priority-alerts/android/src/main/java/com/priorityalerts/mobile/PremiumBilling.kt
- `PriorityAlertsModule` --calls--> `SettingsFiles`  [INFERRED]
  modules/priority-alerts/android/src/main/java/com/priorityalerts/mobile/PriorityAlertsModule.kt → modules/priority-alerts/android/src/main/java/com/priorityalerts/mobile/SettingsFiles.kt
- `main()` --calls--> `dispatch()`  [INFERRED]
  backend/examples/measure_dispatch.rs → backend/src/lib.rs
- `RingingActivity` --references--> `AlarmPayload`  [EXTRACTED]
  modules/priority-alerts/android/src/main/java/com/priorityalerts/mobile/RingingActivity.kt → modules/priority-alerts/android/src/main/java/com/priorityalerts/mobile/Alerts.kt

## Import Cycles
- None detected.

## Communities (32 total, 15 thin omitted)

### Community 0 - "Alerts.kt"
Cohesion: 0.07
Nodes (10): AlarmPayload, AlertActionReceiver, Alerts, handleAlertAction(), onWorker(), ReminderReceiver, Reminders, ScheduleRecoveryReceiver (+2 more)

### Community 1 - "Options"
Cohesion: 0.06
Nodes (12): appLabel(), CaptureService, clean(), AlertMode, ALL, HISTORY, KEYWORDS, Incoming (+4 more)

### Community 2 - "package.json"
Cohesion: 0.05
Nodes (49): { getDefaultConfig }, { withNativewind }, dependencies, expo@57.0.22, expo-font@~57.0.4, @expo-google-fonts/josefin-sans@0.4.2, @expo/vector-icons@15.0.2, nativewind@5.0.0-rc.0 (+41 more)

### Community 3 - "lib.rs"
Cohesion: 0.08
Nodes (30): main(), chrono_now(), Diagnostics, DIAGNOSTICS, diagnostics(), dispatch(), dispatch_inner(), error() (+22 more)

### Community 4 - "LocalStore"
Cohesion: 0.10
Nodes (6): LocalStore, long(), matchingKeyword(), Reminder, Runtime, string()

### Community 5 - "App.tsx"
Cohesion: 0.10
Nodes (26): alertModes, App(), BackendDiagnostics, Editor, filters, FollowUpFilter, Tab, tabs (+18 more)

### Community 6 - "PremiumBilling"
Cohesion: 0.14
Nodes (3): Premium, PremiumBilling, BillingClientStateListener

### Community 7 - "PlayUpdates.kt"
Cohesion: 0.11
Nodes (3): AppReview, PlayUpdates, UpdateStatus

### Community 9 - "ui.tsx"
Cohesion: 0.13
Nodes (21): react, react-native, messages, usePlayUpdates(), Document, documents, LegalFooter(), alerts (+13 more)

### Community 10 - "Text"
Cohesion: 0.19
Nodes (17): FloatingNavigation(), History(), HistoryDetail(), HomeApps(), Reminders(), UpdateCard(), AppPicker(), ReminderEditor() (+9 more)

### Community 11 - "MainActivity.kt"
Cohesion: 0.12
Nodes (3): MainActivity, DefaultReactActivityDelegate, PriorityAlertsUi

### Community 12 - "SettingsPanel.tsx"
Cohesion: 0.17
Nodes (19): defaults, Hours(), Options, optionsOf(), Pick(), Row(), Rule, Rules() (+11 more)

### Community 14 - "Dashboard"
Cohesion: 0.21
Nodes (12): Dashboard(), action(), clearFollowUps(), clearHistory(), configure(), confirmClearFollowUps(), confirmDeleteReminder(), device() (+4 more)

### Community 17 - "Monitor"
Cohesion: 0.27
Nodes (7): Monitor(), editChat(), saveChat(), SettingRow(), useLabel(), Group(), SectionTitle()

### Community 19 - "expo"
Cohesion: 0.22
Nodes (8): package, versionCode, expo, android, name, platforms, slug, version

### Community 21 - "tsconfig.json"
Cohesion: 0.33
Nodes (5): expo/tsconfig.base, compilerOptions, strict, extends, include

### Community 23 - "priority-alerts/package.json"
Cohesion: 0.50
Nodes (3): name, private, version

## Knowledge Gaps
- **5 isolated node(s):** `ALL`, `HISTORY`, `KEYWORDS`, `expo/tsconfig.base`, `priority_backend`
  These have ≤1 connection - possible missing edges. (Counts symbols only; 176 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **15 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `PriorityAlertsModule` connect `Alerts.kt` to `Options`, `PremiumBilling`, `PlayUpdates.kt`?**
  _High betweenness centrality (0.045) - this node is a cross-community bridge._
- **What connects `ALL`, `HISTORY`, `KEYWORDS` to the rest of the system?**
  _5 weakly-connected nodes found - possible missing edges._
- **Should `Alerts.kt` be split into smaller, more focused modules?**
  _Cohesion score 0.07330618289522399 - nodes in this community are weakly interconnected._
- **Why does `Options` connect `Options` to `Alerts.kt`, `LocalStore`, `RingingActivity.kt`?**
  _High betweenness centrality (0.028) - this node is a cross-community bridge._
- **Should `Options` be split into smaller, more focused modules?**
  _Cohesion score 0.05803571428571429 - nodes in this community are weakly interconnected._
- **Why does `LocalStore` connect `LocalStore` to `Alerts.kt`, `Options`?**
  _High betweenness centrality (0.021) - this node is a cross-community bridge._
- **Should `package.json` be split into smaller, more focused modules?**
  _Cohesion score 0.05254901960784314 - nodes in this community are weakly interconnected._