# Planner for Android

Kotlin + Jetpack Compose + Room. minSdk 26, targetSdk 36.

## Layout

| Package | What |
|---|---|
| `core/` | Kotlin port of `shared/` + web domain logic: records, dates, recurrence, day view, reminder times, habits, sort keys, quick-add, scoped edits, todo tree. Pure JVM, unit-tested. |
| `data/` | Room (`records` as JSON + `outbox`), `Repo` (in-memory snapshot, undo, LWW apply), device prefs |
| `sync/` | `SyncClient` (spec/sync-protocol.md over `HttpURLConnection`), `SyncWorker` (every 15 min) |
| `reminders/` | Exact alarms for the next 7 days, notification, reboot/time-change rescheduling |
| `ui/` | Compose screens: Today, Todo, Agenda, Habits, Settings; search on Todo and Agenda (top-bar icon) |

Records are stored as the JSON the server sends. An edit merges the typed fields over that JSON,
so fields added by a newer client survive a round trip through this one.

## Build

```sh
./gradlew :app:testDebugUnitTest   # core tests, incl. spec/recurrence-cases.json
./gradlew :app:installDebug
./gradlew :app:assembleRelease     # R8-minified, ~1.7 MB
```

Debug builds may talk plain HTTP to `127.0.0.1`, `localhost` and `10.0.2.2` (a local
`wrangler dev`); release builds are HTTPS only.

## Release signing

Sideloaded, no Play Store. Create a keystore once and keep it **outside git** (`keystore/` and
`*.jks` are ignored):

```sh
mkdir -p keystore
keytool -genkeypair -v -keystore keystore/release.jks -alias planner \
  -keyalg RSA -keysize 4096 -validity 10000
PLANNER_KEYSTORE_PASSWORD=… PLANNER_KEY_PASSWORD=… ./gradlew :app:assembleRelease
adb install -r app/build/outputs/apk/release/app-release.apk
```

Without `keystore/release.jks` the release build is signed with the debug key (fine for
testing, but you can't later update it with a properly signed build without uninstalling).
Back up the keystore: losing it means uninstalling to update.

## Permissions

| Permission | Why |
|---|---|
| `USE_EXACT_ALARM` | Reminders at the exact minute (allowed for calendar/reminder apps; no user prompt) |
| `POST_NOTIFICATIONS` | Asked when you turn reminders on (Android 13+) |
| `RECEIVE_BOOT_COMPLETED` | Re-plan alarms after a reboot |
| `INTERNET`, `ACCESS_NETWORK_STATE` | Sync |
