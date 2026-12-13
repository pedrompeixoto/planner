# Web keymap

Vim-style, **web only**. One global `keydown` listener dispatches synchronously
through a lookup table: no async work between a key and the visible result.

## Modes

| Mode | Enter with | Leave with |
|---|---|---|
| Normal | default; `Esc` | — |
| Insert | `i` `a` `cc` `o` `O` `Enter` | `Esc` or `Enter` saves; `Ctrl-c` cancels |
| Command | `:` | `Enter` runs; `Esc` cancels |
| Search | `/` | `Enter` jumps; `Esc` cancels |

- A new item left with an empty title is discarded.
- Normal-mode keys accept a count where it makes sense: `5j`, `7x`.
  A digit starts a count only if no key is bound to it (and it isn't `0`); once a count has
  started, every digit extends it. `1`–`4` switch screens, so counts start with `5`–`9`:
  `5j`, `52j`, `60x`. For 2–4, press the key again (`jjj`).
- Multi-key sequences (`gg`, `dd`, `cc`, `za`) time out after 1 s.

## Global (normal mode)

| Key | Action |
|---|---|
| `1` `2` `3` `4` | Today / Todo / Agenda / Habits |
| `j` `k` | Cursor down / up |
| `gg` `G` | First / last item |
| `Ctrl-d` `Ctrl-u` | Half page down / up |
| `x` `Space` | Toggle done (Habits: toggle today's log) |
| `o` `O` | New item below / above |
| `i` `a` | Edit title (cursor at start / end) |
| `cc` | Replace title |
| `Enter` | Open details (notes, tags, rollover, reminder) |
| `dd` | Delete (tombstone). Asks first in the status line: `Delete "Pick tiles"? y/n`, `Delete "Home renovation" and 3 subtasks?`, `5dd` → `Delete 5 tasks (+2 subtasks)?` (once), habits `Delete habit "Gym" and its 42 logs?`. Only `y` deletes; any other key, `Enter` included, keeps it. A repeating entry asks `Delete repeating "Standup": this t · following f · all a`. `u` still undoes. |
| `u` `Ctrl-r` | Undo / redo (session history) |
| `J` `K` | Move item down / up |
| `/` `n` `N` | Search titles and notes (any case, accents ignored, every word), next match, previous match. Todo also finds tasks inside folded goals. Agenda: the rest of the day first, then later days (`N`: earlier days) up to a year away; it opens that day and the status line shows `Tue 15 Dec · Dentist`. Nothing within a year: `Not found: dentist (±1 year)`. Today stays on today. |
| `:` | Command line |
| `?` | Key cheatsheet overlay |

## Todo

| Key | Action |
|---|---|
| `>` `<` | Indent (make it a child of the item above) / outdent |
| `za` | Fold / unfold goal |
| `zM` `zR` | Fold all / unfold all |
| `gp` | Jump to parent |
| `s` | Schedule selected task into the agenda (prompts for a date, default today) |

## Agenda / Today

| Key | Action |
|---|---|
| `h` `l` | Previous / next day |
| `H` `L` | Previous / next week |
| `t` | Jump to today |
| `v` | Switch between day and week view |
| `r` | Toggle rollover on a day task |
| `R` | Add or edit a reminder |
| `Tab` | Switch focus between hour grid and day tasks |
| `J` `K` | On a timed entry: move 15 min later / earlier (on a day task: reorder) |
| `>` `<` | On a timed entry: 15 min longer / shorter |
| `[` `]` | Move the selected entry to the previous / next day |

Mouse drag and drop for all of these: see [drag-and-drop.md](drag-and-drop.md).

**Quick-add syntax** in insert mode on agenda items:

| Typed | Result |
|---|---|
| `Dentist` | Day task |
| `14:00 Dentist` | Timed, 14:00 |
| `14-15:30 Dentist` | Timed, 14:00–15:30 |
| `… !r` / `… !nr` | Force rollover on / off for this task |
| `… @9:30` | Reminder at 9:30 |
| `… @-15` | Reminder 15 min before start |
| `… *daily` / `*weekdays` | Repeat every day / Mon–Fri |
| `… *mon,wed` | Repeat weekly on those days |
| `… *2w thu` | Every 2 weeks on Thursday |
| `… *monthly` / `*yearly` | Repeat on this date every month / year |
| `… *monthly-nth` | Repeat on this weekday of the month ("2nd Tuesday"; 5th becomes "last") |
| `… *daily until 2027-06-30` / `… *daily x10` | With an end date / a number of times |

**Recurring scope prompt:** editing, dragging or deleting an occurrence shows
`this (t) · following (f) · all (a)`; one key picks, `Esc` cancels.

## Habits

| Key | Action |
|---|---|
| `h` `l` | Move between day columns in the week grid |
| `x` `Space` | Toggle log for the selected day |
| `H` `L` | Previous / next week |
| `t` | Jump to this week |
| `T` | Set the target of the selected habit |

## Commands

| Command | Action |
|---|---|
| `:sync` | Sync now |
| `:goto 2026-12-25` (`:g`) | Open the agenda on that date |
| `:at 14:00` / `:at 14-15:30` / `:at none` | Make the selected entry timed / a day task |
| `:repeat mon,wed` / `:repeat none` | Set or remove repeat on the selected entry (same syntax as `*`) |
| `:repeat … until 2027-06-30` / `… x10` | Repeat with an end date / a number of times |
| `:habit Gym 3/w` | Create a habit (`/w` week, `/m` month) |
| `:set rollover` / `:set norollover` | Default rollover for new day tasks |
| `:set confirm` / `:set noconfirm` | Ask before deleting (default) / delete at once |
| `:export` / `:import` | JSON backup |
| `:archive` | Show completed tasks |
| `:notify on` / `:notify off` | Reminders on this browser |
