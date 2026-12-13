# Personal Planner

A fast, local-first planner: long todo list with goals, an hourly agenda with day
tasks, and recurring habit goals ("gym 3×/week"). Dark mode only (Graphite + Amber). Zero running cost.

| Part | Stack | Folder |
|---|---|---|
| Web | SolidJS + Vite + TypeScript, IndexedDB (Dexie), vim keymaps | `web/` |
| Android | Kotlin + Jetpack Compose + Room, touch only | `android/` |
| Sync + web push | Cloudflare Workers + D1 (free tier) | `sync-worker/` |
| Shared code | Recurrence + reminder time rules (TypeScript, used by web and worker) | `shared/` |
| Shared spec | Data model, sync protocol, keymap, drag and drop, theme | `spec/` |

## Principles

1. **Local-first.** The UI only ever reads/writes the local store. Network never blocks a frame.
2. **In-memory on web.** Load IndexedDB into memory at startup; persist + sync asynchronously.
3. **One spec, two clients.** Web and Android implement `spec/` exactly; the server is schema-agnostic.

## Roadmap

1. Spec (`spec/`) ← *current*
2. Sync worker: `/sync`, auth, D1 schema, local tests
3. Web: store + sync client, keymap engine, Today / Todo / Agenda / Habits
4. Web reminders: Notification API + Web Push (service worker, worker cron)
5. Android: Room + sync (WorkManager), Compose screens, exact-alarm reminders
6. Polish: export/import, search, archive, startup profiling
