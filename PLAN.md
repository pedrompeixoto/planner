# Implementation plan

Status: **phases 1–5 implemented** and tested locally (see README → Status). Phase 6 in progress.
The worker is not deployed yet. Where the build differs from this plan, it's noted under
"Changes during implementation" at the end.
Details live in `spec/`: [data model](spec/data-model.md), [sync protocol](spec/sync-protocol.md),
[web keymap](spec/keymap-web.md), [drag and drop](spec/drag-and-drop.md), [theme](spec/theme.md).

## Decisions

| Topic | Decision | Why |
|---|---|---|
| Android | Native Kotlin + Jetpack Compose + Room | Fastest startup and scrolling; free local notifications |
| Web | SolidJS + Vite + TypeScript | Fine-grained updates, near vanilla speed, ~7 KB runtime |
| Data | Local-first; web keeps everything in memory | Network never on the UI path |
| Sync | Own Cloudflare Worker + D1, LWW per record | Free, automatic, no vendor data model |
| Auth | One secret token per install | Single user, no login screens |
| Reminders | Android exact alarms; web Notification API + Web Push via cron | Free on both |
| Day tasks | Per-task `rollover` flag (default from a setting) | User decides at creation |
| Week | Starts Monday | — |
| Theme | Dark only, Graphite + Amber ([spec/theme.md](spec/theme.md)); true-black option on Android | Calm neutrals, the accent stands out for the vim cursor |
| Vim keys | Web only | Android is touch |

## Phase 1 — Sync worker (`sync-worker/`)

1. Wrangler project, D1 schema migration (`records`, `push_subscriptions`, `push_sent`).
2. `POST /sync`: auth, LWW upsert in one batch, seq assignment, paged pull.
3. Tests with Vitest + local D1 (Miniflare): LWW, tie-break, paging, tombstones, bad token.
4. Deploy to your free Cloudflare account (needs your login — I'll ask first).

**Done when:** two simulated devices converge after concurrent edits.

## Phase 2 — Web foundation (`web/`)

1. Vite + Solid + TS, dark theme with plain CSS variables (no UI kit).
2. Store: load IndexedDB (Dexie) into Solid stores at startup; writes update memory,
   then persist and enqueue in the outbox.
3. Sync client: triggers, backoff, clock offset, status indicator, settings screen for URL + token.
4. Keymap engine: modes, counts, sequences, per-screen tables, `?` cheatsheet.
5. Undo/redo stack.
6. Drag engine: Pointer Events, transform-only movement, one write per drop, auto-scroll.

**Done when:** a keypress shows its result in the same frame (< 16 ms) with 5,000 records loaded.

## Phase 3 — Web screens

1. **Todo:** tree list with goals, folding, indent/outdent, reorder, progress, archive, virtualized list,
   drag to reorder and nest.
2. **Agenda:** day view (hour grid + day tasks + carried over + overdue), week overview, quick-add syntax,
   drag to move / resize / switch between timed and day task / move across days.
   Recurring events: `shared/recurrence.ts` + JSON test cases, occurrence overrides,
   this / following / all scope prompt, `*` quick-add and `:repeat`.
3. **Habits:** week grid, toggle logs, progress `●●○ 2/3`, streaks, `:habit`.
4. **Today:** today's agenda, carried over / overdue, habit progress for this week.
5. Search, `:goto`, export/import.

## Phase 4 — Web reminders

1. Reminder UI (`R`, `@9:30` quick-add).
2. Open tab: Notification API with timers.
3. Closed browser: service worker for push only, VAPID keys, `/push/*` endpoints, worker cron.

## Phase 5 — Android (`android/`)

1. Compose project, dark theme, Room schema mirroring the spec.
2. Repository layer + sync client (same protocol), WorkManager periodic sync + sync on resume.
3. Screens: Today, Todo, Agenda, Habits — touch gestures (tap to toggle, swipe to delete,
   long-press drag as in [spec/drag-and-drop.md](spec/drag-and-drop.md), with haptics).
4. Reminders: exact alarms, reschedule on boot and after sync.
5. Baseline Profile for fast startup. Release APK signed locally (sideload, no Play Store fee).

## Phase 6 — Polish

Startup and memory profiling on both clients, empty states, error states, backup reminders.

## Risks and open points

| Risk | Mitigation |
|---|---|
| Concurrent edits to the same record on two offline devices lose one edit | Rare for one user; can upgrade to per-field timestamps later |
| Free tier limits change | Usage is tiny; export/import keeps data portable |
| Android 14+ restricts exact alarms | Use `USE_EXACT_ALARM` (allowed for calendar/reminder apps) |
| Web Push on Safari requires the site to be added to the Home Screen | Main target is Chrome/Firefox on desktop |
| A reminder fires on both phone and browser | `devices` per reminder + a per-device toggle |

## Changes during implementation

| Planned | Built | Why |
|---|---|---|
| Room schema mirroring the spec | One `records` table storing each record's JSON, plus `outbox` | Same shape as the server; fields from newer clients survive an edit; one migration path |
| `sh.calvin.reorderable` for todo drag | Own long-press drag | Nesting needs the web's onto/between/level hit-testing anyway |
| OkHttp | `HttpURLConnection` | One request type; smaller APK |
| `@cloudflare/vitest-pool-workers` | `@cloudflare/vitest-plugin` | The former is deprecated |
| Counts like `3x` | Counts start with `5`–`9` | `1`–`4` switch screens instantly (no wait for a possible count) |
| — | `v` week view, `T` habit target, `*monthly-nth`, `until` / `xN` | Small additions to the keymap spec |
| Done todos hidden | Visible until the end of the day, then in `:archive` | You see what you finished today |
| — | A series with an occurrence today doesn't also carry a missed one | Avoids "Gym" twice on Today |
| — | One occurrence can't switch timed ↔ day task | An override can't express it cleanly; use following/all |
| Android: drag past the edge to change day, week view | Not yet | Date field / "Tomorrow" in the entry sheet; day pager |

## Not in scope (for now)

Sharing with other people, iOS, Play Store release, light theme,
calendar import/export (iCal) — the repeat model is iCal-compatible, so it can come later.
