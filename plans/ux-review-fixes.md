# Plan: UX review fixes (Today redesign, touch-friendly entry, colors, dock, per-screen polish)

Status: **implemented 14 Dec 2026** (approved the same day). Differences from the plan are listed at the end.

Scope, as agreed after the UX review on 14 Dec 2026:
1. Today becomes a "right now" screen, no longer a copy of Agenda
2. Entering times, reminders and repeats without typing codes: live preview + pickers
3. Amber only for "focus / now"
4. Habits use green for done, on both platforms
5. Android: the quick-add field folds into a `+` on the dock; the dock hides while scrolling
6. Per-screen fixes: Agenda, Today, Todo, Habits, shared chrome

Not in this plan: the rest of the accessibility notes (TalkBack descriptions for `↻ ↑ ●○`,
48dp checkboxes). Only the contrast fixes that come with section 4 are included.

The uncommitted Android changes in `AgendaParts.kt`, `AgendaScreen.kt` and `Root.kt` (the date next
to the "Today" title, edge-scroll work) are kept and built on, not reverted.

---

## 1. Today = "right now"

Agenda keeps the hour grid and stays the place to plan and browse days. Today drops the grid and
answers "what now, what's left, did I do my habits". Both platforms show the same content, in this order:

```
Today  Mon 14 Dec                         2 of 5 tasks done
┌──────────────────────────────────────────────┐
│ NOW   09:30–09:45  Standup         ends in 8 min │   ← or NEXT  11:00 Design review · in 1 h 20 min
│ NEXT  11:00–12:00  Design review    in 1 h 20 min │     or "Nothing else scheduled today"
└──────────────────────────────────────────────┘
HABITS    [✓ Gym ●○○] [ Read ●●●●●○○○○○ ] [ Meditate ●○○○○ ]
TASKS     ☐ Water the plants   from 12/12
          ☐ Send the invoice
          ☐ Call the bank      overdue
          2 done ▸                              ← done tasks collapse here; tap to expand
LATER TODAY
          13:00–14:00  Lunch with Ana
          18:00–19:00  Gym  ↻
          Earlier (1) ▸                         ← past entries, collapsed
                                  Open in Agenda →
```

- **Now / Next card**: the entry running now (with "ends in N min") and the next one ("in N min"). When
  nothing is running, only Next. After the last entry: "Nothing else scheduled today". No entries
  at all: the card is hidden. Updates on the existing per-minute tick. Tap an entry → its edit sheet
  (Android) / details (web).
- **Habits**: check-in chips (the current Android strip, also on web). Tap toggles today's log.
  Logged today: green check + `doneSoft` background (section 4).
- **Tasks**: overdue, carried over and today's day tasks in **one** list, distinguished by their
  badges (`overdue`, `from 12/12`) instead of three section headers. Overdue first, then carried,
  then today's, each in their usual order. Done ones move into a collapsed "N done" row.
- **Later today**: remaining timed entries as a compact list (time · title · `↻` · `@reminder`).
  Past entries go into "Earlier (N)", collapsed. "Open in Agenda →" jumps to today in Agenda,
  scrolled to now.
- Header count: "2 of 5 tasks done" counts day tasks (incl. overdue and carried), not events.
  This replaces "1/7 done".
- Quick-add on Today is the same as now (`9:30 Call` → timed, `Call` → day task).
- Long-press drag to reorder tasks stays on Android. Drawing an entry on the grid moves to
  Agenda only.

**Web**: one column, max 720 px wide, left-aligned with the header. `j`/`k` move through
Now/Next entries, tasks and later entries in screen order; `x`, `Enter`, `dd`, `J`/`K` (reorder
tasks), `r`, `R` work as now. The habits row: `x` on a chip toggles it (the cursor stops on the
chips like any row). `[`/`]` on an entry still move it to another day.

**Android**: `TodayScreen` stops reusing `AgendaDay`. New `TodayScreen.kt` with `NowCard`,
`HabitStrip` (moved from `AgendaScreen.kt`), the task list and `LaterList`. Shares `InstanceRow`.

**Code**: a pure `todayModel(view, nowMinute)` → `{ now, next, tasks, doneTasks, later, earlier }`
in `shared/` (TS) and `core/` (Kotlin), unit-tested on both: running entry, back-to-back entries,
entry crossing midnight is not possible (clamped already), no entries, all past.

## 2. Entering times, reminders and repeats without typing codes

The quick-add codes keep working (and stay the fast path on the web). Two additions:

### 2a. Live preview while typing (both platforms)

As you type in quick-add, a line above the field shows what the parser understood, in words:

```
🕘 9:30–10:30 · 🔔 10 min before · ↻ Mon, Wed · rolls over         Call
[ Add for today — 9:30 Call @-10 *mon,wed !r                       ]
```

- Shown only when something beyond the title was recognised; plain "Call" shows nothing.
- Parts that look like a code but don't parse show in red: `@-1x` → "🔔 can't read '-1x'". The
  entry is still added with that text left in the title, as now.
- **Web**: the preview shows in the status line while in insert mode on an agenda/today item.
- **Placeholders** become plain language, without codes: Today "Add for today — try 9:30 Call",
  Agenda "Add to Tue 15 — try 14:00 Dentist". The full syntax stays in the `?` overlay (web) and in a
  "Shortcuts" help row in Settings (Android).
- Uses the existing `QuickAdd.parse` / `parseQuickAdd` plus a small `describe(parsed)` → text,
  tested on both platforms with the same cases.

### 2b. Pickers in the Android edit sheet

`AgendaEditSheet` replaces its free-text fields:

| Now | Becomes |
|---|---|
| Date `2026-12-14` text | Chip showing "Mon 14 Dec" → Material date picker; quick chips "Today", "Tomorrow" |
| Time `14:00-15:00` text | "All day" switch (= day task). Off → two chips, start and end, each opening the Material time picker (24 h); changing the start keeps the duration |
| Reminder `-15 / 9:30` text | Chips: None · At start · 5 min · 15 min · 1 h · Custom… (time picker → "at 9:30") |
| Repeat `mon,wed` text | Chips: Never · Daily · Weekdays · Weekly; Weekly shows seven day toggles M T W T F S S, preset to the entry's weekday |
| Roll over switch | Unchanged; only shown for day tasks |

- The Todo sheet's "Do today / Tomorrow" stay, plus a "Pick date…" chip (date picker).
- Repeat cases the chips can't show (an existing series with an interval or end date, if any were
  made on the web) show as a read-only line "Custom: every 2 weeks on Mon" with a "Change" that
  resets to the chips.
- Web details panel: keeps text fields (keyboard-first), but each gets the same preview line under it.

## 3. Amber only for "focus / now"

| Use | Now | After |
|---|---|---|
| Vim cursor, active tab, mode pill, focus ring | amber | amber (unchanged) |
| Today's date marker, now line, Now/Next card | amber | amber |
| Current/next event on the grid | amber outline (same as cursor) | `accentSoft` background + 3 px amber left bar; cursor keeps the outline, so they can't be confused |
| Ticked checkbox | amber fill | `muted` fill, dark check; the row's text stays struck through and muted |
| Text buttons ("Show completed", "Fold all", "This week", "Show archived") | amber | `text` colour, or moved into a menu (sections 6 Todo/Habits) |
| Habit target met, filled habit cell | amber (Android) | green `done` (section 4) |
| Progress bar on goals (web Todo) | amber | `muted` while open, green when all done |
| Primary buttons (Save) | amber | amber (unchanged: one per sheet) |

`spec/theme.md` gets an "Amber means" list so it stays this way.

## 4. Habits: green for done

- Android habit cells, Today chips (logged today) and target-met dots use `done` green like the web.
- New token `doneSoft` = `#4ADE802E` for the logged chip background. Added to `spec/theme.md`, CSS
  variables and `Tokens`.
- Contrast fix that comes with it: empty **past** cells/circles use a new `borderStrong` = `#5A6170`
  (3.0:1 on `bg`, 3.4:1 on true black; meets WCAG 1.4.11; today's `border` is 1.45:1); **future** cells have no border and 50 % opacity, so
  "missed" and "not yet" look different. Today keeps the amber ring.

## 5. Android dock: `+` instead of a field, hides while scrolling

```
 ╭──────────────────────────────────────────╮
 │ ☀ Today   ☰ Todo   ▦ Agenda   ✓ Habits │ (+) │
 ╰──────────────────────────────────────────╯
```

- The quick-add field is gone from the resting state. A round `+` button sits at the right end of
  the glass dock (same glass, amber `+`).
- Tap `+` → the field slides up above the dock with the keyboard open, with the screen's
  placeholder and the preview line (2a). Enter adds and keeps the field open for the next one
  (as now); Back, tapping outside, or an empty Enter closes it.
- "Nothing yet — tap to add", tapping an empty grid slot, and tapping a day in the week strip
  then `+`, all open the same field, prefilled as they are today.
- **Hide while scrolling**: scrolling down (content moving up) by more than 24 dp slides the dock
  down out of view; any scroll up, reaching the end of the list, or a tap on the status bar area
  brings it back. Never hidden while the field is open, during a drag, or when the list doesn't
  scroll.
- The tab bar drag (switching screens by sliding along it) is unchanged.
- `LocalDockInset` stays the full dock height so content can always scroll clear of it.

## 6. Per-screen fixes

### Agenda
- **Opens at the current hour**: on today, the grid scrolls so the current hour sits a third
  of the way down; on other days, to the first timed entry (or the day start hour).
  Web: always (tasks are in their own pane). Android: only when the day has no tasks (day tasks,
  carried, overdue), because there they sit above the grid in the same scroll; with tasks it opens
  at the top. (Android Agenda layout may be redesigned later.)
- **Hour labels**: grid lines start after the label gutter, so `06:00` no longer reads `—06:00` (both).
- **Short entries** (< 30 min): time and title on one line, vertically centred, minimum height
  20 px; text clipped with an ellipsis instead of spilling past the box (web; Android already one line).
- **Web week view**:
  - Title shows the week: "14–20 Dec 2026", with the `this week` pill when it is.
  - Each day column: day tasks first, then a hairline, then timed entries (like all-day events in
    calendars). Carried-over and overdue keep their badges (`from 12/12`, `overdue`).
- **Web Day / Week**: one segmented control instead of two separate buttons.
- **Android ‹ › arrows**: real 48 dp icon buttons with chevron icons instead of text glyphs.
- **Week strip dot** (days with entries): kept, muted, and also shown on the selected day (today
  it's hidden under the pill).
- Habits stay off Agenda: they now live on Today and Habits, so the earlier "Today has habits and
  Agenda doesn't" inconsistency goes away with section 1.

### Today
Covered by section 1. In addition, web Today no longer shows the empty middle/right columns.

### Todo
- **Web width**: the list is capped at 760 px; progress (bar + `1/3`) stays right-aligned inside it.
- **Fold arrow**: 16 px instead of ~8 px, `muted`, `text` on hover; the whole goal row's left
  gutter is the click target.
- **Notes marker**: `≡` → a small note icon with a "Has notes" tooltip (web) / description (Android).
- **Completed tasks**: tasks ticked today still stay visible (on purpose: you see what you did
  today), but sink to the bottom of their goal and are dimmed. The button becomes
  "Show older completed (12)" / "Hide older completed", so its label matches what you see.
- **Scheduled chip**: a task linked to an agenda entry (`taskId`) shows a small chip with its date:
  "Today", "Tue 15", "overdue". Tap → opens that day in Agenda.
- **Android top row**: "9 open" stays; "Show older completed" and "Fold all / Unfold all" move into a
  `⋮` menu in the top bar (shown on Todo only).

### Habits
- **Web layout**: the name column is 220 px and the day grid sits right next to it. Progress reads
  "1/3 this week" / "5/10 this month" with the dots. Streak shows as `↑3` after the progress only
  when > 1; the empty "Streak" column header goes.
- **Web hint** ("x logs the selected day · :habit Gym 3/w") leaves the title line; it shows in
  the empty state and the `?` overlay.
- **Missed vs not yet**: section 4 (future cells dimmed, past empty cells with the stronger border).
- **Android monthly habits**: "5/10 this month" text with a thin green bar instead of ten dots;
  weekly targets ≤ 7 keep the dots, with "1/3" next to them.
- **Android edit affordance**: a `›` chevron at the end of each habit's name row.
- **Show archived**: only shown when archived habits exist; Android → `⋮` menu on Habits;
  web → link after the last habit + `:archived` command.
- Target outside 1–31 in the sheet: inline error under the field instead of silently clamping.

### Shared chrome
- **Web nav date**: removed from the top-right (each screen header shows its date).
- **Web status line**: transient messages ("Synced", "saved") clear after 3 s. The sync indicator on the
  right shows a dim dot when all is well (tooltip "Synced 2 min ago"), and words only when
  something needs attention: `3 pending`, `offline`, `sync error` (red, click → Settings).
- **Android sync badge**: hidden when synced or when sync isn't set up ("● local" goes). Shown
  only for `offline`, `3 pending` (after 30 s), or `sync error` (red, tap → Settings).
- **Web mouse affordances**: "+ Add task" row at the end of Todo, Today tasks and Agenda tasks;
  "+ New habit" on Habits. Clicking one starts insert mode on a new item, as `o` on the last row.
  Rows get a hover state and a `⋯` button with Details / Schedule / Delete.

---

## Order of work

Each step leaves both apps working and tests passing:

1. Theme tokens (`doneSoft`, `borderStrong`) + amber clean-up + green habits (sections 3, 4) — small, touches everything once
2. Shared chrome (web + Android)
3. `todayModel` + tests, then Today on web, then Android (section 1)
4. Agenda fixes (scroll to now, labels, short entries, week view, segmented control, arrows)
5. Todo fixes
6. Habits fixes
7. Quick-add preview + `describe()` tests (2a), then the Android edit-sheet pickers (2b)
8. Android dock `+` and hide-on-scroll (section 5)
9. Update `spec/` (theme, keymap for Today's cursor order), README screenshots + `seed-demo.mjs` run

Checks after each step: `pnpm test && pnpm typecheck`, web e2e, `./gradlew :app:testDebugUnitTest`, and
screenshots of the changed screens from the emulator and the web app to compare with the review.

## Decisions (answered 14 Dec 2026)

1. Android Agenda scrolls to now only when the day has no tasks (above).
2. Drawing entries is Agenda only; Today has no grid.
3. Ticked checkboxes: muted grey (the proposal; not objected to).

## Changes during implementation

- **Web week view**: timed entries first, then a hairline, then day tasks (the plan said day tasks
  first). The `j`/`k` order of the day model is timed-then-tasks, so the screen now matches the keys.
- **Todo, ticked today**: still shown and struck through, but **not moved** to the bottom of their goal:
  reordering the displayed rows would break drag-and-drop and `J`/`K`, which work on row positions.
- **Android menus**: the Todo and Habits `⋮` menus sit at the end of each screen's own header row
  (the "9 open" / week row), not in the top app bar.
- **Web Habits**: no `⋯` row menu (habits have no details panel on the web). Added instead: `+ New habit`
  (opens `:habit `), and "Show archived (N)" with Unarchive, also `:archived`.
- **Today on the web**: `Tab` (grid ↔ tasks) is gone there, since there is no grid.
- **Bug fixed on the way** (web): a press that started on an entry and ended on empty grid (selecting
  an entry scrolls the grid when it's partly cut off) started a new entry at the release point.
  The smoke test hit it whenever it ran late in the day.
- **README**: web screenshots regenerated; the Android screenshots and demo GIF still show the old
  dock and Today.
