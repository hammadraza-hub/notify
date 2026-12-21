# Priority Alerts backend plan and status

This document describes the code currently in this repository and the remaining backend work. The starting point for this inventory is commit `22fa993`. Status means implemented in code, not that every Android device and permission combination has been tested.

## Architecture today

```text
React Native screens (src/)
  -> Expo native module / Kotlin (modules/priority-alerts/android/)
      -> Rust JNI command dispatcher (backend/src/lib.rs)
      -> Kotlin SQLite store, preferences, notification listener and Android alarms
```

The app is local first. Kotlin currently owns the durable `priority_alerts.db` History, duplicate fingerprints and reminder rows, plus Android notification and alarm operations. Rust owns in-process watched-app/chat matching, Follow Up classification and process diagnostics. Kotlin saves Rust watch state in Android SharedPreferences and reconciles SQLite reminders into Rust with IDs such as `sqlite-reminder:42`. There is no cloud account or sync service. The Android release manifest has no Internet permission.

## Module inventory

| Module | Current status | How it works now | Remaining work |
| --- | --- | --- | --- |
| Core models and command protocol | Working foundation | Version 1 JSON requests and structured success/error responses; Rust models for watched apps/chats, events and Follow Ups. | Split the single Rust source file into focused modules; define stable model migrations and revision checks for all editable records. |
| React Native / Kotlin / Rust bridge | Working | `src/native.ts` calls the Expo module; `PriorityAlertsModule.kt` dispatches commands on a worker; `RustBackend.kt` calls JNI and restores/saves watch snapshots. Invalid requests return structured errors. | Add contract and fault-injection tests for Android persistence and JNI failures. |
| Settings and permission status | Partial | Kotlin preferences hold monitoring, selected apps, keywords and full-screen choice. The UI shows Notification Access, posting and exact-alarm status. | Move business settings to versioned Rust storage while keeping Android permission checks in Kotlin. |
| Notification ingestion | Working Android path | `CaptureService.kt` receives allowed Android notifications, extracts title/body and available conversation ID/name, and ignores group summaries, progress and ongoing items. | Add app-specific extraction tests and explicit outcomes for unsupported/incomplete notifications. |
| Watched apps | Working | Kotlin filters by monitoring enabled and selected packages; the app picker saves selection; Rust mirrors it for matching. | Make one persisted owner and add sync/recovery tests for settings changes. |
| Watched specific chats | Partial | Rust matches stable conversation ID when available, otherwise exact conversation name for the selected app. Kotlin asks Rust only when a chat rule exists. UI can add a chat. | Add list/edit/enable/disable/delete UI, identity warnings and real messaging-app tests. |
| Matching rules | Partial | Rust evaluates watched app/chat decisions. Kotlin still evaluates urgent keywords and triggers alerts. | Move keyword priority, cooldown and action decisions into one ordered Rust pipeline; define precedence for multiple matches. |
| Duplicate control | Working in Kotlin | A SHA-256 fingerprint and `seen` SQLite table suppress repeated updates within a short expiry window. | Move policy into Rust-owned storage without changing existing History behavior; test updated notifications with genuinely new messages. |
| Alert orchestration | Partial | Kotlin posts urgent alerts and records saved/matched/alerted/blocked History outcomes. | Have Rust request an action and record requested/delivered/blocked/failed results after Kotlin reports the Android outcome. |
| History | Working in Kotlin | SQLite stores searchable notification entries, supports deletion, and prunes entries older than seven days. | Add a non-destructive Rust database migration, configurable retention and pagination tests. |
| Follow Up | Working hybrid | Kotlin SQLite keeps stable reminder IDs, title, due time, state and revision. React Native supports create/edit, Pending/Scheduled/Overdue/Done, snooze, complete and scoped deletion. Rust classifies synced records; SQLite remains authoritative. | Migrate to one durable Rust owner only after preserving IDs and scheduled alarms; add recovery and conflict tests. |
| Follow Up Rules | Placeholder only | The UI has a titled empty view. No automatic rule behavior or durable rule API is enabled. | Agree on trigger, app/chat scope, delay, title template, duplicate policy and consent; then implement storage, commands and tests. |
| Scheduler and recovery | Working Android path | Kotlin schedules/cancels alarms, checks reminder revisions on delivery, and re-schedules saved reminders after recovery events. | Add a Rust desired-action journal and result acknowledgement, with retry/reconciliation for interrupted operations. |
| Diagnostics | Basic working | Rust counts commands, errors, matches/rejections and slowest command in the current process. Settings shows those counts and Android permission/listener status without message text. | Add bounded failure counters, migration status, scheduling failures and Android end-to-end performance checks. |
| Backup/export | Not implemented | Android backup is excluded; data stays on the phone. | Design validated local export/import and deletion controls if requested. |
| Cloud accounts and sync | Deferred by product decision | No cloud backend or account system exists. | Optional Phase 8: authentication, encrypted sync, conflict handling and multi-device tests. |

## Runtime flows

1. **Notification:** Android listener -> Kotlin extraction and watched-app gate -> optional Rust chat match -> Kotlin duplicate check and SQLite History insert -> Kotlin keyword check and Android alert -> History outcome update. Notifications from the app itself are ignored.
2. **Follow Up:** UI command -> Kotlin SQLite reminder mutation -> Android schedule/cancel -> Kotlin reconciles SQLite rows into Rust -> Rust returns derived status. Pending has no due time; Scheduled is future due; Overdue is due and incomplete; Done is completed.
3. **Restart:** Kotlin reloads preferences and SQLite. Rust watch snapshots are restored from SharedPreferences; SQLite reminders are reconciled into Rust when loaded or after alarm/recovery actions. Process diagnostics counters reset.
4. **Failure handling:** Rust validates version, size and watched-app/chat input before state changes. Kotlin checks SharedPreferences commits and rolls back Rust in-memory mutations on persistence failure. Android permission failures must be shown as blocked/unavailable, not successful delivery.

## Original phase status

| Phase | Status and evidence | What remains |
| --- | --- | --- |
| 1. Foundation | Implemented: Rust library, JNI bridge, protocol and health command run in Android. | Module split and broader bridge contract tests. |
| 2. Rules | Partial: watched-app/chat matching works; a synthetic watched-app notification was captured on a real phone. | Unified Rust keyword/priority pipeline and real chat/urgent-alert tests. |
| 3. Storage | Partial: Kotlin SQLite and Rust watch snapshots persist; existing reminder IDs are preserved. | Rust-owned database, versioned non-destructive migrations and single-writer handoff. |
| 4. Follow Up | Working hybrid: CRUD, four filters and scoped deletion tested on phone; SQLite is the owner. | Rust storage migration and wider conflict/failure tests. |
| 5. Scheduling | Working Android path: scheduling, cancellation, revision checks and recovery exist. | Rust desired-action journal, result acknowledgements and retry tests. |
| 6. Automation | Pending: Follow Up Rules is an empty view until behavior is specified. | Approve exact rule semantics, then implement and test. |
| 7. Release checks | Rust tests, TypeScript typecheck, Kotlin compile, Clippy, signed preview APK and real-phone smoke tests passed. The phone listener captured a synthetic notification; the temporary record/app were removed. | Emulator is blocked by the machine's missing accelerator until an approved restart/setup; add fault-injection and real chat/urgent-alert checks. |
| 8. Optional cloud | Deferred. | Only start when multi-device sync is requested and private-data scope is agreed. |

The preview APK is locally signed for testing, not a production Play Store build. No Phase 9 was part of the original backend plan; a store release can be planned separately.

## Next implementation order and completion checks

1. **Specify Follow Up Rules.** Decide which notifications create a Follow Up, allowed apps/chats, keyword conditions, delay, title, duplicate window and default enabled state. Completion: examples and expected outcomes approved before any automatic rule is activated.
2. **Rust database migration.** Add schema versions and migrations; import existing Kotlin History/reminders with stable IDs and revisions; preserve alarm mappings; make import idempotent. Switch each table to a single writer only after read-back comparison. Completion: upgrade and interrupted-migration tests preserve old records and alarms.
3. **Unified Rust decision pipeline.** Normalize incoming events, evaluate app/chat/keyword rules and deduplication in a defined order, then return a typed alert/follow-up action. Kotlin performs Android actions and reports their actual outcomes. Completion: match/reject/cooldown/permission cases pass unit and phone tests without duplicate alerts.
4. **Complete Follow Up Rules and scheduler coordination.** Persist rule CRUD, link generated Follow Ups to source notification/rule IDs, journal desired alarms, acknowledge Kotlin results and reconcile on restart/reboot/time or permission changes. Completion: one qualifying event creates exactly one expected Follow Up; edit/delete/reboot leaves no stale alarm.
5. **Finish management and release checks.** Add watched-chat management, useful private-safe diagnostics, failure injection, real-device chat/keyword tests and emulator checks when acceleration is available. Completion: documented test matrix passes and production signing/privacy review is done before any store release.
6. **Optional cloud.** Keep local mode fully usable. If approved later, design account, API, encryption, per-record revisions, conflict resolution and export/deletion. Do not sync message text or chat names without an explicit privacy decision.

## Useful checks

- Rust: `cargo test --manifest-path backend/Cargo.toml` and `cargo clippy --manifest-path backend/Cargo.toml --all-targets -- -D warnings`.
- React Native types: `npm run typecheck`.
- Android: build the checked-in `android/` project with the required JDK, SDK, NDK and Rust Android targets; install a preview APK on a test device without clearing app data.
- Runtime: verify permission status, one isolated watched notification, History outcome, all Follow Up filters, scheduling/cancellation, process restart and cleanup of test data.
