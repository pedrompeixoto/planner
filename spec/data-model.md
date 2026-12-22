# Data model

All synced entities share the same envelope, so the server can store them generically.

## Conventions

| Kind | Format | Example |
|---|---|---|
| Id | UUIDv7 string, generated on the client | `0193b6e2-…` |
| Local date | `YYYY-MM-DD`, no time zone | `2026-12-14` |
| Local time | `HH:MM`, 24h | `09:30` |
| Timestamp | Unix epoch milliseconds (UTC) | `1765700000000` |
| Ordering | `sortKey`: fractional index string (insert between two items without rewriting siblings) | `"a0"`, `"a0V"` |

Week starts on **Monday**. Week/month boundaries use the device's local time zone.

## Envelope (every synced record)

```ts
interface Envelope {
  type: 'task' | 'agenda' | 'occurrence' | 'habit' | 'habitLog' | 'reminder' | 'setting' | 'shopItem' | 'recipe' | 'meal'
  id: string
  updatedAt: number   // epoch ms, client clock corrected by server offset (see sync-protocol.md)
  deviceId: string    // device that made the last change
  deleted: boolean    // tombstone; records are never hard-deleted by clients
}
```

## Task — the long todo list

```ts
interface Task extends Envelope {
  type: 'task'
  title: string
  notes: string
  parentId: string | null      // a "goal" is any task that has children
  done: boolean
  completedAt: number | null
  sortKey: string              // order among siblings
  tags: string[]
  createdAt: number
}
```

- Goal progress = done children ÷ all non-deleted children (direct children only).
- Completing a goal does not auto-complete children, and vice versa.
- Deleting a task tombstones its whole subtree.
- A completed task stays visible in the list until the end of the day it was completed
  (`completedAt` ≥ start of today), then only shows in the archive view (`:archive` on web,
  "Show completed" on Android).

## AgendaItem — hour grid entries and day tasks

```ts
interface AgendaItem extends Envelope {
  type: 'agenda'
  date: string                 // YYYY-MM-DD the item was planned for
  start: string | null         // HH:MM; set → timed entry in the hour grid
  end: string | null           // HH:MM; only when start is set
  title: string
  notes: string
  done: boolean
  completedOn: string | null   // YYYY-MM-DD the user marked it done
  rollover: boolean            // only meaningful for day tasks (start == null)
  taskId: string | null        // optional link to a Task from the long list
  sortKey: string              // order among the day's untimed tasks
  repeat: Repeat | null        // set → this item is a recurring series; `date` is the first occurrence
}
```

### What shows on day `D`

Let `today` be the current local date.

| Section | Rule |
|---|---|
| Hour grid | `date == D && start != null` |
| Day tasks | `date == D && start == null` (done items: where `completedOn == D` or `date == D`) |
| Carried over *(only when D == today)* | `start == null && !done && rollover && date < today` |
| Overdue *(only when D == today)* | `start == null && !done && !rollover && date < today` |

- Rollover is **computed, not stored**: nothing rewrites `date` at midnight, so no daily sync churn.
- Timed entries never roll over or become overdue.
- A rolled-over task completed today shows as done on today (`completedOn == today`).
- New day tasks take `rollover` from the `rolloverDefault` setting; the user can toggle it when creating or editing.
- Recurring items take part through their computed occurrences (next section).

## Recurring events

Both timed entries ("Team meeting, Mondays 09:00") and day tasks ("Take out trash, every
Tuesday") can repeat. A series is **one** `AgendaItem` with `repeat` set. Occurrences are
**computed** for the visible range, never stored, so a daily event costs one record forever.

```ts
interface Repeat {
  freq: 'daily' | 'weekly' | 'monthly' | 'yearly'
  interval: number             // every N days/weeks/…; 1 = every
  weekdays: number[]           // weekly only: 1 = Mon … 7 = Sun; e.g. [1, 3] = Mon + Wed
  monthMode: 'dayOfMonth' | 'nthWeekday'   // monthly: "on the 14th" or "2nd Monday"
  until: string | null         // last possible date, inclusive
  count: number | null         // or: stop after N occurrences (until and count are exclusive)
}
```

| Example | Repeat |
|---|---|
| Every day | `daily`, interval 1 |
| Weekdays | `weekly`, weekdays `[1,2,3,4,5]` |
| Mon + Wed + Fri | `weekly`, weekdays `[1,3,5]` |
| Every 2 weeks on Thursday | `weekly`, interval 2, weekdays `[4]` |
| Monthly on the 14th | `monthly`, `dayOfMonth` (months without that day are skipped) |
| Last Friday of the month | `monthly`, `nthWeekday` from the first date (the 4th or 5th Friday → "last") |
| Birthday | `yearly` (29 Feb → 28 Feb in other years) |

A subset of iCalendar RRULE, so an iCal import/export can map onto it later.

### Occurrence — changes to one date of a series

```ts
interface Occurrence extends Envelope {
  type: 'occurrence'
  id: string                   // deterministic: `${seriesId}:${originalDate}`
  seriesId: string
  originalDate: string         // the date the rule produced
  cancelled: boolean           // "delete this event only"
  done: boolean
  completedOn: string | null
  // overrides; null = use the series value
  date: string | null          // moved to another day
  start: string | null
  end: string | null
  title: string | null
  notes: string | null
}
```

- An occurrence record exists only when that date differs from the series (done, moved,
  renamed, cancelled). Deterministic ids keep two devices from creating duplicates.
- To show day `D`: expand every series overlapping `D`, apply its occurrence records, and
  add occurrences moved *into* `D` from another day.

### Editing a recurring item

Every edit, drag or delete on an occurrence asks for the scope:

| Scope | What changes |
|---|---|
| **This event** | Writes or updates its `Occurrence` |
| **This and following** | Ends the series the day before (`until`) and creates a new series from this date with the change |
| **All events** | Updates the series; other occurrences keep their overrides, the edited occurrence drops its overrides of the changed fields (so the edit shows on it) |

Completing an occurrence is always "this event" and doesn't ask.
A single occurrence can't switch between timed and day task ("this event" with a time change
from or to `null` is refused); use "following" or "all".

### Recurring day tasks: rollover and overdue

Only the **most recent** missed occurrence carries over or shows as overdue; older missed ones
count as skipped. Missing a daily task for a week leaves one item on Today, not seven.
If the series also has an occurrence **today**, that one stands in for the missed ones: nothing
is carried over or overdue for that series.

### Recurring events vs habits

A recurring event is a **fixed schedule** ("gym class Mon + Wed 18:00"). A habit is a **count
in any days** ("gym 3× a week, whenever"). Both exist; nothing links them automatically.

## Habit — recurring goals

```ts
interface Habit extends Envelope {
  type: 'habit'
  title: string
  target: number               // e.g. 3
  period: 'week' | 'month'     // e.g. 3 per week
  archived: boolean
  sortKey: string
  createdAt: number
}
```

## HabitLog — "I did it on this day"

```ts
interface HabitLog extends Envelope {
  type: 'habitLog'
  id: string                   // deterministic: `${habitId}:${date}`
  habitId: string
  date: string                 // YYYY-MM-DD
  note: string
}
```

- **At most one log per habit per day.** The deterministic id means two devices logging
  the same day converge on one record instead of duplicating.
- Toggling off sets `deleted = true`; toggling on again sets `deleted = false`.
- Progress = non-deleted logs with `date` inside the current period ÷ `target`.
  Shown as `Gym ●●○ 2/3`. Exceeding the target is allowed (`4/3`).
- Streak = consecutive past periods where the target was met.

## Reminder

```ts
interface Reminder extends Envelope {
  type: 'reminder'
  itemId: string               // an AgendaItem (single or series)
  offsetMinutes: number | null // timed entries: minutes before start (0 = at start)
  atTime: string | null        // day tasks: HH:MM on the task's day
  devices: ('android' | 'web')[]
}
```

- Reminders attach to agenda items only. To be reminded of a Todo task, schedule it into the agenda.
- Fire times are **computed** from the item, never stored, so moving or dragging an entry moves its
  reminder automatically, and a recurring series reminds on every occurrence.
- Default for a timed entry: `offsetMinutes = 0`.
- Not fired for done, cancelled or deleted occurrences.
- Android schedules exact alarms for the next 7 days of fire times, refreshed after each sync,
  each fired alarm and each reboot.
- The worker computes fire times with the same rules for Web Push (see sync-protocol.md).

### Shared recurrence code

Expanding repeats and computing fire times must give the same answer everywhere:

- `shared/recurrence.ts`: used by the web app **and** the worker (both TypeScript).
- `android/.../Recurrence.kt`: a port, checked against the same JSON test cases (`spec/recurrence-cases.json`).

## ShopItem — the shopping list

One record per thing you buy, kept after it's bought so it can be suggested next time.

```ts
interface ShopItem extends Envelope {
  type: 'shopItem'
  id: string            // deterministic: `shop:${normalized name}` (lowercase, accents removed, single spaces, ≤120 chars)
  title: string         // as shown: "Greek yogurt"
  quantity: string      // free text: "", "2", "500 g"
  aisle: string         // "" = Other
  note: string
  onList: boolean       // false = known item, not to buy now (feeds suggestions)
  inCart: boolean       // ticked in the store; only meaningful while onList
  cartedAt: number | null
  timesBought: number   // +1 each time it leaves the list from the cart
  addedAt: number       // last time it was put on the list
  createdAt: number
  stock?: string | null   // at home: "1 kg"; "" = some, no amount; null or absent = none
  pack?: string           // how it's sold: "1 kg", "6"
  buying?: string | null  // how much went in the cart
  sizes?: {               // what its units are worth, so that "2 + 500 g" adds up; absent = not known
    unit: string          // what it's bought in: "g", "ml", "can", "" = pieces
    base: 'g' | 'ml'
    each: { [unit: string]: number }   // one can = 400 (g); amounts in words too: "a bunch" = 30
  } | null
  sameAs?: string | null  // merged into the item with this id
}
```

- **Same name, same record.** Adding "milk" on two devices offline converges on `shop:milk`.
- **Typing:** `2 milk` (quantity 2), `500g flour` or `500 g, flour` (quantity "500 g"), `2 cans, tomatoes`
  (any word for the amount needs the comma; `tomatoes, 2 cans` works too), `batteries #hardware`
  (aisle Hardware). A known item comes back with its aisle, quantity and note; one already on
  the list is not duplicated (a typed quantity or aisle updates it).
- **List view:** to buy grouped by aisle (case-insensitive; alphabetical, "Other" last; oldest
  added first), then the cart in the order things went in.
- **Cart:** ticking sets `inCart`. Clearing it (or a new day, for items ticked before today)
  sets `onList = false, inCart = false, timesBought + 1`. Removing without buying sets
  `onList = false` only. "Forget" tombstones the record (no more suggestions).
- **Suggestions:** known items not on the list whose name starts with what's typed, then whose
  words do; most bought first.
- **The list is worked out, not stored:** what you added (`onList`, `quantity`) plus what the planned
  meals need that isn't in `stock`, rounded up to whole `pack`s (pieces without a unit to whole ones).
  An ingredient nobody has touched yet has no record. Same units add up and subtract (g/kg, ml/l:
  `shared/src/quantity.ts`); others stay apart: `2 + 500 g`. Stock without an amount covers any need,
  and any stock covers spoons of it; otherwise what can't be compared stays on the list.
- **Buying** (clearing the cart) adds `buying` to `stock` if a recipe uses the item or it's kept at home
  already; other things (batteries) are only counted as bought.
- **Sizes** make different units add up, compare with `stock` and come out of it when cooking. Amounts to
  buy are shown in `unit` (or the pack's unit), rounded up to whole pieces. What has no size stays apart.
  Amounts you typed and recipes are never rewritten.
- **Merging** (`sameAs`) keeps the other item as a hidden record: its name, typed or in a recipe, means the
  kept item, also when cooking gives something back. Clearing `sameAs` separates them; forgetting the kept
  item does too. If two devices merge the same two opposite ways, both keep the smallest id.
- **Old app versions** ignore `sizes` and `sameAs` but don't lose them.
- **Tidying with AI** (`shared/src/tidy.ts`, `core/Tidy.kt`): the worker suggests aisles, merges and sizes
  ([sync-protocol.md](sync-protocol.md)); the apps do the sums and write normal `shopItem` changes.
- **Renaming** changes the id: the item is written under the new id and the old record is
  tombstoned; renaming onto a known item merges the two (counts added, list state kept).
- Code: `shared/src/shop.ts`, ported to `android/.../core/Shop.kt` (same test cases).

## Recipe

```ts
interface Recipe extends Envelope {
  type: 'recipe'
  title: string
  slots: ('breakfast' | 'lunch' | 'dinner')[]   // the meals it suits
  ingredients: string   // for one dose, one per line, typed like shopping items: "500 g, flour #baking"
  steps: string
  createdAt: number
}
```

Deleting a recipe empties its meals from today on; past meals keep its name.

## Meal — one meal of the plan

```ts
interface Meal extends Envelope {
  type: 'meal'
  id: string            // deterministic: `meal:${date}:${slot}`; no record or a tombstone = empty
  date: string
  slot: 'breakfast' | 'lunch' | 'dinner'
  kind: 'cook' | 'leftovers' | 'out'            // out = not cooking (eating out, delivery)
  from?: string | null  // kind leftovers: id of the cooked meal
  doses?: number | null // kind cook: how many; null or absent = automatic
  finished?: boolean    // kind cook: its leftovers are finished
  recipeId: string | null
  title: string         // the recipe's name when it was picked
  note: string          // kind out: "Pizza"
  chosen: boolean       // you picked the recipe: Regenerate keeps it
  cooked: boolean       // ticked: its ingredients are out of stock, and it needs nothing more
  used: { [shopItemId: string]: string }   // what it took, given back when it's unticked or changed
}
```

- **Doses:** `doses`, or automatically 1, and 2 once a leftovers meal is taken from it. Ticking asks how
  many were cooked and fixes the number; unticking makes it automatic again if that gives the same number.
- **Leftovers:** a cooked, ticked meal with 2 doses or more is listed at the top of At home until you say
  it's `finished`. Doses are only a guide: it can go in any number of meals, which never buys more.
  A leftovers meal can also be planned from a meal not cooked yet, up to 7 days before it. Records
  without `from` repeat the nearest earlier cooked lunch or dinner (a breakfast: the nearest breakfast).
- **Finished** empties the meals after today that were going to use them. Today's stay, since that may be
  when they were finished.
- **Generate** fills the empty meals of two weeks from a date, never before today. A recipe comes up
  at most 3 times in them and never twice on a day, less likely the more it's used; with too few
  recipes the rest stays empty. **Regenerate** also replaces random picks, not `chosen` or `cooked` ones or marks.
- **Picking by hand** offers only the recipes whose `slots` include the meal; a recipe with no slots is
  offered for none.
- **Weekly run:** on `mealPlanDay` the two weeks from next Monday are filled, once per week
  (`mealPlanLast`). It runs after a sync (or at start / day change without sync), seeded with that
  Monday, so two devices pick the same meals. It starts after the first plan made by hand.
- **Shopping:** cooked meals from today on that aren't ticked count as needs, all doses included.
- **Cooked** takes the ingredients, all doses, out of `stock`, never below zero, and stores what it took in
  `used`. Changing `doses` later corrects `stock` by the difference.
- Code: `shared/src/meals.ts`, ported to `android/.../core/Meals.kt` (same test cases, same picks).

## Setting — synced preferences

```ts
interface Setting extends Envelope {
  type: 'setting'
  id: string                   // the key, e.g. 'rolloverDefault'
  value: unknown               // JSON
}
```

| Key | Type | Default |
|---|---|---|
| `rolloverDefault` | boolean | `true` |
| `defaultReminderDevices` | `('android'\|'web')[]` | `['android','web']` |
| `dayStartHour` / `dayEndHour` | number | `6` / `23` (hour grid range) |
| `confirmDelete` | boolean | `true` (ask before every delete: web `y/n`, Android dialog) |
| `mealPlanDay` | number | `5` (weekday of the weekly meal plan, 1 = Mon … 7 = Sun; `0` = only by hand) |
| `mealPlanLast` | date | none (last weekly run; set by the first plan made by hand) |
| `timeZone` | IANA name | device's zone on first run, e.g. `Europe/Lisbon` (the worker needs it to turn local times into push times) |

## Device-local state (never synced)

`deviceId`, `syncToken`, `serverUrl`, `syncCursor`, `clockOffset`, outbox of pending changes,
UI state (folded goals, last screen, cursor position), per-device "receive reminders" toggle.
