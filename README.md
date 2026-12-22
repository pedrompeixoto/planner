# Personal Planner

A fast, local-first planner: long todo list with goals, an hourly agenda with day
tasks, recurring habit goals ("gym 3×/week") a shopping list that remembers what you buy, and a random meal plan from your recipes that fills it with what you don't have at home. Dark mode only (Graphite + Amber). Zero running cost.

| Part | Stack | Folder |
|---|---|---|
| Web | SolidJS + Vite + TypeScript, IndexedDB (Dexie), vim keymaps | `web/` |
| Android | Kotlin + Jetpack Compose + Room, touch only | `android/` |
| Sync + web push | Cloudflare Workers + D1 (free tier) | `sync-worker/` |
| Shared code | Dates, recurrence, day view, reminder times, sort keys, shopping list, meal plan (TypeScript; ported to Kotlin in `android/.../core`) | `shared/` |
| Shared spec | Data model, sync protocol, keymap, drag and drop, theme | `spec/` |

## Screenshots

<p align="center">
  <img src="docs/screenshots/android-demo.gif" width="270" alt="Android: drawing an entry on the agenda, scrubbing the week, dragging the tab bar">
  <img src="docs/screenshots/android-today.png" width="216" alt="Android Today">
  <img src="docs/screenshots/android-agenda.png" width="216" alt="Android Agenda">
</p>
<p align="center">
  <img src="docs/screenshots/android-todo.png" width="216" alt="Android Todo">
  <img src="docs/screenshots/android-habits.png" width="216" alt="Android Habits">
</p>

Android: press and drag on an empty part of the agenda to draw an entry; drag along the glass
tab bar or the week strip to switch screens or days.

| Web: Today | Web: Agenda (day) |
|---|---|
| ![Web Today](docs/screenshots/web-today.png) | ![Web Agenda day view](docs/screenshots/web-agenda.png) |
| **Web: Todo** | **Web: Agenda (week)** |
| ![Web Todo](docs/screenshots/web-todo.png) | ![Web Agenda week view](docs/screenshots/web-week.png) |

The data is made up: `node docs/seed-demo.mjs http://127.0.0.1:8787 dev-token` fills a local `wrangler dev` server
with it (dates relative to today).

## Principles

1. **Local-first.** The UI only ever reads/writes the local store. Network never blocks a frame.
2. **In memory.** Both clients load their local database into memory at startup and persist + sync in the background.
3. **One spec, two clients.** Web and Android implement `spec/`; the server is schema-agnostic.
   `spec/recurrence-cases.json` is run by both the TypeScript and the Kotlin tests.

## Status

All six phases of [PLAN.md](PLAN.md) are implemented and tested.

| Check | Command | Result |
|---|---|---|
| Shared logic (TS) | `pnpm --filter @planner/shared test` | 222 tests |
| Worker (local D1 + Web Push crypto) | `pnpm --filter @planner/sync-worker test` | 25 tests |
| Web store / keymap / domain | `pnpm --filter @planner/web test` | 45 tests |
| Web end-to-end (Chromium) | `pnpm --filter @planner/web e2e` / `e2e:sync` | 107 checks / two-device sync |
| Android core (JVM) | `cd android && ./gradlew :app:testDebugUnitTest` | 90 tests incl. all shared recurrence cases |

Measured on the web with 5,000 tasks + 600 agenda items: `j`/`k` ≈ 0.3 ms per key, toggle/reorder
2–6 ms including layout, boot 52 ms. Android release build on an emulator with software rendering:
cold start ≈ 550 ms, 46 MB PSS (a real phone will be faster).

## Develop

Requirements: Node 22+, pnpm 12, JDK 21 and the Android SDK (for `android/`).

```sh
pnpm install
pnpm test && pnpm typecheck

# sync worker on http://127.0.0.1:8787 with a local D1
cd sync-worker
echo 'SYNC_TOKEN=dev-token' > .dev.vars      # gitignored
pnpm migrate:local && pnpm dev

# web app on http://localhost:5173 — set the server URL + token in Settings (or `:settings`)
cd web && pnpm dev
```

Android: open `android/` in Android Studio, or

```sh
cd android
./gradlew :app:installDebug
adb reverse tcp:8787 tcp:8787   # then use http://127.0.0.1:8787 as the server URL (debug builds only)
```

## Deploy (free tier)

1. **Worker + database**
   ```sh
   cd sync-worker
   npx wrangler login
   npx wrangler d1 create planner          # paste the printed database_id into wrangler.jsonc
   pnpm migrate:remote
   TOKEN=$(openssl rand -hex 32) && echo "$TOKEN" && echo "$TOKEN" | npx wrangler secret put SYNC_TOKEN
   # ↑ prints the token: save it, every device needs it (Cloudflare can't show it again;
   #   re-run to replace it)
   node scripts/vapid.mjs                  # optional, for web push: then `wrangler secret put` both values
   pnpm deploy
   ```
   Set `VAPID_SUBJECT` in `wrangler.jsonc` to a `mailto:` address of yours before enabling push.
2. **Web app** – it's a static site: `pnpm --filter @planner/web build`, then host `web/dist`
   anywhere static (e.g. `npx wrangler pages deploy web/dist`). Push reminders need HTTPS.
3. **Android** – `./gradlew :app:assembleRelease`; see [android/README.md](android/README.md) for signing.
   **Updating:** deploy the worker before the apps whenever a release adds a record type (the
   shopping list, recipes and meals did). The worker refuses a sync request containing a type it doesn't know, so a
   new app on an old worker stops syncing until the worker is updated. The AI buttons on the shopping list need
   an updated worker too, but syncing works without it.
4. On each device: Settings → server URL (`https://planner-sync.<you>.workers.dev`) + token → Save & sync.

## Backups

Web `:export` downloads all records as JSON; `:import` merges a file back (last write wins).
