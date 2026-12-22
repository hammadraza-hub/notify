# Priority Alerts

Priority Alerts is an Android app for monitoring notifications, sounding alarms for urgent keywords, keeping a searchable history, and scheduling reminders. The React Native screens use NativeWind 5 and Tailwind CSS 4. Josefin Sans is bundled through Expo Font, with readable sizes defined in `global.css`; the native alarm screen includes its own licensed bold font asset. The theme uses primary blue `#0095FD`, soft blue `#A8C5D3`, and navy text `#203541`; edit `global.css` for the shared palette. The Android notification listener and alarms are implemented in Kotlin.

## Run locally

Use Node.js 22.13 or newer, JDK 17, and Android Studio with the Android SDK and NDK required by Expo SDK 57. The checked-in `android/` project includes app-specific integration. Build that project to use the notification listener and alarms.

```sh
npm ci
npm run typecheck
npm run android
```

`npm start` starts Metro when a development build is already installed. `npm run bundle:android` builds the Android JavaScript bundle and assets.

To build a preview APK on Windows:

```powershell
cd android
.\gradlew.bat :app:assembleRelease
```

The APK is in `android/app/build/outputs/apk/release/`. Add `-PreactNativeArchitectures=arm64-v8a` for a smaller ARM 64-bit preview. Configure your own release key before publishing.

NativeWind 5 is pinned to `5.0.0-rc.0` with its matching `react-native-css` release candidate. See the [NativeWind setup guide](https://www.nativewind.dev/v5/getting-started/installation) for the tested Expo and Tailwind version combination.

## Test on Android

1. In **Monitor**, grant **Notification Access** and allow the app's Android notifications. These are separate permissions.
2. Choose **Watched apps** or explicitly enable **Watch all eligible apps**.
3. Send a normal message and one containing a configured keyword such as `urgent`. Both should appear in **History** if their source notifications are available. The keyword match should post an alert.
4. Open a saved notification and tap **Remind later**. Schedule for one minute and put the app in the background to check reminder delivery.

Choose **Exact reminders** if precise delivery matters. Full-screen alerts depend on Android permissions and phone settings. The app can only inspect text Android provides in each notification.

## Release diagnostics

**Settings → Backend diagnostics** shows Rust request and error counts, match/rejection counts, record counts, permission status, and the slowest command since the app process started. It reports an error code only; notification text and chat names are not included. Counts reset when the process restarts.

Run `cargo test --manifest-path backend/Cargo.toml` for backend failure and state checks. Run `cargo run --manifest-path backend/Cargo.toml --release --example measure_dispatch` for a synthetic Rust-core matching baseline. That benchmark excludes Android notification delivery and JNI overhead. Verify the built APK on a real device before distribution.

## Implementation

- `src/` contains the React Native screens, forms, and typed native bridge. The theme tokens live in `global.css`.
- `modules/priority-alerts/` contains the local Expo module and Kotlin engine for notification access, alarms, SQLite history, and reminders. `backend/` contains the Rust watch matching and Follow Up state engine, packaged into Android through JNI.
- SQLite remains the durable source for Follow Up records and Android alarm IDs. The Android bridge reconciles those records into Rust using namespaced IDs when reminders load or change, and after alarm delivery or recovery. This preserves existing reminders and keeps History and watch rules separate.
- The Android application ID is `notify.notificationassist.alertapp`. Android installs this separately from the previous `com.priorityalerts.mobile` app, with separate data and permissions. The Kotlin namespace stays `com.priorityalerts.mobile` for the existing Expo module, notification listener and Rust JNI entry point. Future updates require the same application ID and signing key. Local builds use a debug signing configuration. Keep signing keys private.
- History and reminders stay on the device. The release manifest excludes internet access and Android backups.

For the backend implementation status and remaining module plan, see [BACKEND_PLAN.md](BACKEND_PLAN.md).
