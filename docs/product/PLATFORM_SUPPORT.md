# Platform Support Strategy

## Current development reality

Red Light RNG is architected as a cross-platform Android + iOS application, but current real-device development and field validation are **Android-first** because an iPhone is not presently available for testing.

This is a validation constraint, not a decision to make the product Android-only.

## Required architecture boundary

Platform-sensitive background location behavior must remain behind a narrow adapter/service boundary.

Shared code should own:

- route models and geometry;
- run lifecycle/domain state;
- raw telemetry data shape;
- persistence interfaces and shared SQLite logic where practical;
- start/finish/checkpoint algorithms;
- PB/Gold/Sum-of-Best calculations;
- analytics and post-run explanations;
- most UI and navigation.

Platform adapters should own only behavior that genuinely differs by operating system, such as:

- requesting and interpreting location permissions;
- starting/stopping background location services/tasks;
- OS lifecycle handling needed for locked/background operation;
- native foreground-service/session configuration;
- platform-specific location quirks.

The first implementation may use one shared Expo-backed adapter if it works. If Android later needs Kotlin or iOS later needs Swift, those should be alternative implementations of the same conceptual boundary rather than reasons to rewrite shared product code.

## Android status

Android is the platform that must be field-tested during the current development phase. Background/locked-screen tracking claims require real Android-device evidence.

### Android home-screen widget (#87)

The widget is Android-only and lives behind the platform boundary as a local Expo module (`modules/red-light-widget`): an `AppWidgetProvider`, a non-exported trampoline activity for taps, and a small local display cache in `noBackupFilesDir` (status text only, no coordinates, outside Android auto-backup). iOS has no module, the JS bridge resolves to a no-op, and an iOS widget is out of scope.

- **Manifest/security:** the provider receiver is `exported="false"` and only declares `APPWIDGET_UPDATE` (the system delivers it to the explicit component); the trampoline activity is non-exported; widget `PendingIntent`s are explicit and `FLAG_IMMUTABLE`; no new permissions, no boot receiver, no periodic (`updatePeriodMillis=0`) work, no network. The only alarm is one claim-expiry alarm (see below). The app ID and EAS signing are untouched.
- **START:** a tap opens the app in the foreground (so Android's background-start restrictions are respected) and the app runs the same global START as the in-app button after startup reconciliation. START arms observation only. If a ride is already armed/active/pending, or a recording interlock applies, the tap just opens that screen. A START is only honoured from the home screen: on resume, a START consumed while another screen (place editor, settings, course editor) is open is dropped, never run, so unsaved edits are never replaced. A START that was tapped while the app was already open and is still pending is discarded once the app has left the foreground or a ride lifecycle change happened after it; a START older than 2 minutes is discarded.
- **Claim expiry alarm:** each published claim (armed, active, recording, finalizing) with a 12-hour bound schedules ONE one-shot `AlarmManager.set` on the `RTC` clock (not `RTC_WAKEUP`, not exact, so no exact-alarm permission and no wake lock). It fires a broadcast to the non-exported provider, which re-renders the widget into the unknown state. Every accepted snapshot write replaces it, and it is cancelled when the new snapshot has no bound. Because it is non-wakeup, it fires on the next device wake-up, not at the exact expiry instant. Reboot clears alarms; the boot-count check covers that case. Force-stop also cancels alarms, so the widget keeps its last text (with its "Updated" caption) until the app is opened again.
- **Freshness limits (not hidden):** the widget is a cache of the last published status. A force-stop disables widget taps/updates until the app is opened again, and nothing tracks after a force-stop; after a reboot the OS does not restart tracking and no boot receiver is added, so a widget that claimed armed/active/recording shows "Status unknown, open Red Light RNG" (boot-count change), as it does 12 hours after its last publish or if the device clock moved backwards. Process death alone is covered because the background-location task republishes on every lifecycle transition and the app republishes on every start and resume. The widget never reports a start-zone or GPS readiness, to avoid per-sample updates.
- **No timer:** an elapsed timer was deliberately omitted. A native `Chronometer` keeps counting by itself, so after a missed finish update, process death, force-stop or reboot it would keep showing a "live" ride that is over. The active state shows a static "Started HH:mm" (from the canonical start time) and "Updated HH:mm" instead.
- Real Android launcher/background behavior is not provable by unit tests; the owner QA list in issue #87 is required, and Gradle compilation of the module is only exercised by the Android PR APK workflow.

## iOS status

iOS is an intended supported platform but remains **unvalidated** until a physical iPhone is available.

Until then:

- keep the project build/config structure compatible with iOS;
- do not claim iOS background tracking works merely because shared Expo APIs compile;
- do not prematurely add iOS-specific workarounds without device evidence;
- preserve the platform adapter boundary so later iOS validation/fixes stay localized.

When an iPhone becomes available, create a dedicated iOS validation ticket. Any required iOS-specific fix should be implemented in the platform layer whenever practical, followed by regression testing of shared behavior.
