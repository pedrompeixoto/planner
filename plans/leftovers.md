# Plan: leftovers you control

Status: **implemented 19 Dec 2026** (approved the same day).

Recipes, meals and At home are built (see `plans/`). This changes only how leftovers work.

**Now:** a Leftovers meal always repeats the last cooked meal, and the app decides the doses.
**New:** you say how many doses you cooked, leftovers stay available until you say they're finished, and meanwhile you can add them to any meal.

## Doses
- Every cooked meal gets a **Doses** field, in its panel and when you tick it as cooked.
- It's 1 while no leftovers are planned from the meal, and **2 as soon as they are**. A number you type always wins.
- Doses decide what's on the shopping list and what cooking takes out of At home.
- Changing the doses after ticking corrects At home by the difference.

## While you have leftovers
- Ticking a meal as cooked with 2 or more doses puts it under **Leftovers**, at the top of At home: `Lasagne · cooked Thu · 4 doses · in 2 meals`.
- **Add to a meal** from there, or choose Leftovers on a meal (`e` on web). With more than one to choose from, it asks which; the newest is first.
- You can add them to as many meals as you like. That never buys more: the doses are only shown as a guide, and nothing disappears by itself.
- You can still plan leftovers ahead, from a meal that isn't cooked yet.
- If you ticked a meal with 1 dose and food is left anyway, raise its doses and it shows up there.

## Finished
- **Finished** on the leftovers removes them from the list. Only you do this.
- Coming meals that were going to use them become empty, so you can pick something else or generate. Past meals stay as they were. Undo brings it all back.

## How it's built
- `meal` gains `doses` (empty = automatic), `from` (which cooked meal the leftovers are) and `finished`.
- Leftovers already in your plan keep pointing at the meal they repeat today.
- No sync worker update is needed: it's the same record type.
- Order: shared logic and tests, web, Android, specs, then the browser and emulator checks.

## Decided
- A meal has 1 dose when no leftovers are planned from it.
- Finishing leftovers leaves today's meals alone, since that may be when you finished them; only later ones become empty.
