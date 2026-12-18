# Priority Alerts

Android 8+ (API 26) Flutter app for notification alarms, searchable local history, and reminders. The interface is built in Flutter. Kotlin receives Android notifications and schedules alerts even when the Flutter screen is closed, subject to Android’s permissions and background behavior.

## Phone par try karo

1. Install the preview APK on an Android test phone. It uses a development signing key and an original interface.
2. Open **Priority Alerts → Monitor → Allow notification access**. Android’s settings page will let you grant or revoke access. **Android notifications** is a separate permission for showing alarms and reminders.
3. Open **Watched apps**. Select WhatsApp or another app, or explicitly enable **Watch all eligible apps**. Monitoring starts on the first saved selection. Check the switch if monitoring was previously paused.
4. Check **Urgent keywords**. The defaults are `urgent`, `asap`, and `emergency`. Add words or phrases separated by commas.
5. Send a regular notification and a second message containing `urgent` from another device. Both should appear under **History**, and the matching message should post an urgent alarm notification if permitted.
6. Open the saved entry and select **Remind later**. Schedule a one-minute reminder for a quick test. You can also create one directly in **Reminders**. **Exact reminders** in Monitor controls whether the app can request precise delivery.

**Test alarm sound** opens the local alarm player. A real message from a watched app tests the listener, keyword matching, and Android notification delivery together. A matching alert first uses Android’s alarm notification channel. Opening the alert shows a looping alarm screen with **Dismiss**, **Snooze 5 minutes**, and, when available, **Open source app**. You can opt into a lock-screen alarm in Monitor. Android decides whether it can open full-screen based on special access, device state, and device rules. When full-screen is unavailable the urgent notification is the fallback. Alarm volume, Do Not Disturb, and channel settings affect the audible result.

If Android restricts notification access for a sideloaded APK, test with a developer installation using `flutter run` on your own test device. The app checks only the content Android includes in each notification. Hidden previews, notifications blocked by Android or the source app, redacted sensitive text, and old messages that never reached the listener are outside this capture flow.

## Data

- New eligible notifications from watched apps are stored on the device for up to 7 days, capped at the latest 2,000. History cleanup runs on capture and when opening History. Search supports app, title, and message text.
- You choose the watched apps. Other apps are discarded before persistence. Group summaries, ongoing media/progress items, and the app’s own notifications are ignored. Short-lived deduplication prevents repeated updates from sounding multiple times.
- Clear saved notifications from **History → menu → Clear history**. Reminders have their own list and deletion controls. The app stores the reminder name you enter, with an optional reference to the source app.
- No account, backend, or analytics. The release manifest has no internet permission. The app database and preferences are excluded from Android backup and transfer.

## Build from source

Install [Flutter](https://docs.flutter.dev/install) and the Android SDK for Flutter development. This prototype was set up with Flutter 3.35.7, Dart 3.9.2, JDK 17, and Android SDK 36. Extract the source into a short path on Windows to reduce Gradle path-length issues. Open a terminal in the extracted project:

```powershell
flutter pub get
flutter analyze
flutter test
flutter run
```

For an installable local preview:

```powershell
flutter build apk --release
```

The APK is written to `build/app/outputs/flutter-apk/app-release.apk`. This project uses a local development key for preview builds. Configure your own release signing and permanent application ID before publishing or distributing updates.

The native bridge uses Flutter MethodChannel and a change stream. Kotlin owns the SQLite database so background events do not depend on a live Flutter engine. The first release pairs a simple keyword list with Android-managed alerts. Full per-contact rule profiles, widget support, and Pro billing are outside this version.
