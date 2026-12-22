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
  started, every digit extends it. `1`–`8` switch screens, so counts start with `9`:
  `9j`, `90x`. For fewer, press the key again (`jjj`).
- Multi-key sequences (`gg`, `dd`, `cc`, `za`) time out after 1 s.

## Global (normal mode)

| Key | Action |
|---|---|
| `1` … `8` | Today / Todo / Agenda / Habits / Shop / Meals / Recipes / At home |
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

**Preview while typing:** the status line shows what quick-add understood
(`🕘 09:30–10:30 · 🔔 10 min before · ↻ every Mon, Wed`) and, in red, codes it can't read
(`can't read '@-1x'`; they stay in the title). The details panel shows the same under each field.

## Today

No hour grid (that's Agenda). The cursor runs over the screen in order: the Now / Next card,
the habit chips, the tasks (overdue, carried over, today's), "N done" when open, Later today,
Earlier when open.

| Key | Action |
|---|---|
| `x` `Space` | Toggle done; on a habit chip, log / un-log today |
| `o` `O` | New entry (quick-add syntax; a time makes it timed) |
| `J` `K` | Reorder a task; on a timed entry, 15 min later / earlier |
| `Enter`, `dd`, `r`, `R`, `[` `]` | As on Agenda |

## Habits

| Key | Action |
|---|---|
| `h` `l` | Move between day columns in the week grid |
| `x` `Space` | Toggle log for the selected day |
| `H` `L` | Previous / next week |
| `t` | Jump to this week |
| `T` | Set the target of the selected habit |

## Shop (`5`)

The list goes aisle by aisle, then "In the cart". The cursor runs over the items in that order.

| Key | Action |
|---|---|
| `x` `Space` | Into the cart / back on the list (the cursor stays in place, on the next item) |
| `o` `O` | Add: `2 milk`, `500g flour`, `batteries #hardware`. Enter adds and stays open for the next; `Tab` takes the first suggestion; `Esc` closes |
| `i` `a` `cc` | Rename |
| `q` | Quantity (on top of what the planned meals need; in the cart: how much you're buying) |
| `p` | Pack size, e.g. `1 kg`: the list shows whole packs |
| `#` | Aisle |
| `Enter` | Note |
| `dd` | Remove from the list (kept for suggestions; `u` undoes) |
| `C` | Clear the cart: bought, off the list |

**Organize with AI** on the Other heading (`:aisles`) picks an aisle for items without one. **Review list** at
the top (`:review`) suggests merges and sizes in a panel: `Space` unticks a line, `Enter` applies, `Esc` cancels.
The `⋯` menu has Sizes… and, for merged items, Separate.

## Meals (`6`)

A row per day, a column per meal, from today to the end of the week after next.

| Key | Action |
|---|---|
| `h` `l` | Previous / next meal |
| `H` `L` `t` | A week earlier / later, back to today |
| `Enter` | Open the meal: ingredients and steps, or pick something else |
| `r` | Another random recipe |
| `x` | Cooked: asks how many doses, and takes its ingredients out of what's at home; again puts them back |
| `e` | Leftovers: eat a cooked meal again; asks which if there are several (`Enter` = the newest) |
| `-` | Not cooking, with an optional note |
| `dd` | Empty the meal |
| `gn` | Generate: fill the empty meals of two weeks (asks from when) |
| `gr` | Regenerate: new random meals; keeps the ones you chose or cooked and your marks |

## Recipes (`7`)

A lane per meal, side by side; a recipe that suits several is in each. Meals without recipes have no lane.
Ingredients are typed one per line as `quantity, ingredient`.

| Key | Action |
|---|---|
| `h` `l` (or `←` `→`) | Previous / next lane, on the same row or the lane's last one |
| `j` `k` | Down / up; past the end of a lane they continue into the next / previous one |

`o` adds (name, then its panel opens), `Enter` opens, `cc` renames, `dd` deletes.

## At home (`8`)

| Key | Action |
|---|---|
| `o` | Add what you have: `1 kg rice`, or just `salt` |
| `Enter` | Amount left; on leftovers: add them to a meal, change the doses, or finish them |
| `q` | Amount left; on leftovers: doses cooked |
| `p` `#` | Pack size, aisle |
| `dd` | Gone (finished or bad); back on the shopping list if coming meals need it. Leftovers: finished, and coming meals that were going to use them become empty |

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
| `:archive` | Show older completed tasks (done before today) |
| `:archived` | Show / hide archived habits |
| `:buy 2 milk` | Add to the shopping list from any screen |
| `:have 1 kg rice` | Add to what's at home |
| `:plan 2026-12-28` / `:replan …` | Generate / regenerate two weeks from that date (none = next Monday) |
| `:forget` | Shop: forget the selected item for good (no more suggestions) |
| `:aisles` | Shop: pick an aisle with AI for items without one |
| `:review` | Shop: merge the same thing under two names, and make amounts add up, with AI |
| `:uncheck` | Shop: take everything back out of the cart |
| `:notify on` / `:notify off` | Reminders on this browser |

## Mouse

Everything above also works with the mouse: rows show a `⋯` menu on hover (Details, Schedule,
Delete, with their keys), lists end with a `+ Add …` row, the y/n delete question has clickable
`y` / `n`, and a todo scheduled in the agenda shows a date chip that opens that day.
