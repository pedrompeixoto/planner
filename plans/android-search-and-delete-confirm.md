# Plan: search on Android (per screen), web Agenda search across days, confirm before deleting

Status: **draft for review**. No code yet.

## What exists today

| | Web | Android |
|---|---|---|
| Search | `/` jumps the cursor to the next title match **in the current list only** (Todo: all tasks incl. folded; Agenda: only the day on screen). `n` / `N` repeat. | None |
| Delete | Immediate, `u` undoes: `dd` (todo + its subtree, `5dd` = 5 rows), `dd` on an agenda entry (repeating: asks this / following / all), `dd` on a habit | Immediate with an Undo snackbar: swipe a todo left, "Delete" in the task / entry / habit sheets (repeating: scope dialog) |

So today you can't find "dentist" if it's next month, and a slip of `dd` or a swipe deletes at once.

## 0. Search on Android, per screen

The web keeps its `/` `n` `N` quick jump. On Android each list screen gets its own search,
opened from a search icon in the top bar (shown only on Todo and Agenda). The field slides in
under the top bar with the keyboard open: "Search todos" / "Search agenda". `×` or Back closes it.

Matching on both: title and notes, case- and accent-insensitive, every word must match
(`tiles kitchen` finds "Pick *kitchen* *tiles*"), live as you type. Deleted records never match.

**Todo — filters the tree in place**
- Shows matching tasks plus their parent goals (parents dimmed, so the path stays visible),
  folded goals opened as needed. Completed tasks are included, after the open ones.
- Rows work as usual: tap to open, checkbox to toggle, swipe. Drag is off while filtering.
- "3 matches" in the header row. Closing the search shows the full list again, scrolled to the
  last task you opened.

**Agenda — list of entries across all dates**
- Replaces the day pager while open: `Tue 15 Dec · 15:00 Dentist`, upcoming nearest first, then past
  most recent first. A repeating series shows once, with its next date and `↻`; an occurrence
  renamed on its own shows as its own result. Capped at 50 ("+120 more — keep typing").
- Tap a result → search closes, the agenda opens on that date with the entry highlighted.

**Code:** `core/Search.kt` (pure: `matches`, `filterTree`, `agendaResults`; unit-tested for word
order, accents, ancestors kept, series once, renamed occurrence, past/upcoming order, deleted
excluded) + a `SearchBar` composable used by both screens. Linear scan, no index.

## 0b. Web: Agenda search across days (keeps `/`)

`/` `n` `N` keep working exactly as now; on the **Agenda** they just don't stop at the end of the day.

- `/dentist` + `Enter`: next match on the current day after the cursor, as today. If there is none,
  the agenda moves forward day by day (up to a year) to the first day with a match and puts the
  cursor on it. Status line shows `Tue 15 Dec · Dentist`.
- `n`: next match, crossing into later days the same way. `N`: previous match, crossing into
  earlier days (up to a year back).
- Matches titles (and notes), case- and accent-insensitive, same as the current-day search.
  Repeating events are found on their dates like any entry.
- `Not found: dentist (±1 year)` when nothing matches.
- Todo `/` is unchanged (it already searches every task, folded ones too).
- Cost: scanning a year day by day uses the existing day view; ~600 entries → a few ms, only on `Enter` / `n` / `N`.

## 1. Confirm before deleting

### Behavior

Every delete asks first. Undo stays as a second safety net.

| What | Web prompt (status line) | Android |
|---|---|---|
| One todo | `Delete "Pick tiles"? (y/n)` | dialog: **Delete** / Cancel |
| Todo with subtasks, or `5dd` | `Delete "Home renovation" and 3 subtasks? (y/n)` / `Delete 5 tasks (+2 subtasks)? (y/n)` | same text in the dialog |
| Agenda entry, not repeating | `Delete "Dentist"? (y/n)` | dialog |
| Repeating entry | the existing scope prompt *is* the confirmation: `Delete repeating "Standup": this (t) · following (f) · all (a) · Esc cancels` | the existing scope dialog, titled "Delete repeating event", with Cancel |
| Habit | `Delete habit "Gym" and its 42 logs? (y/n) — :archive keeps them` | dialog with **Delete**, **Archive instead**, Cancel |

- Web: only `y` confirms; any other key (incl. `Enter`) cancels, so a fast `dd` + `Enter` can't delete by accident.
- Android swipe-left on a todo: the dialog opens; Cancel puts the row back.
- Bulk `5dd` on the agenda asks once for the whole batch (repeating ones still get their scope prompt).
- Setting **"Confirm before deleting"**, on by default, synced (`setting` id `confirmDelete`):
  web `:set confirm` / `:set noconfirm`, Android a switch in Settings. Off = today's behavior.

## 2. Spec and doc updates

- `spec/keymap-web.md`: Agenda `/` `n` `N` across days, `y/n` delete prompt, `:set (no)confirm`.
- `spec/data-model.md`: `confirmDelete` setting.
- `spec/drag-and-drop.md`: swipe-to-delete asks first.
- README: test counts.

## 3. Tests

- Web unit: delete prompt text for single / subtree / counted / habit.
- Web e2e: on the Agenda, `/` finds an entry next month and `N` comes back; `dd` then `n` keeps the task, `dd` then `y` deletes it, `u` brings it back; `:set noconfirm` deletes at once.
- Android on the emulator: Todo search finds a task inside a folded goal; Agenda search finds an entry next month and opens that day; swipe → Cancel keeps the row, Delete removes it, Undo restores.

## Order and commits

1. Android search (`Search.kt` + tests, search bar on Todo and Agenda)
2. Web Agenda `/` across days
3. Web delete confirmation + setting
4. Android delete dialogs + setting
5. Spec / README

## Open questions

1. Confirm every delete, or only "big" ones (subtasks, several items, a whole series, habits) and keep
   single items instant with Undo? The plan confirms everything, with a setting to turn it off.
