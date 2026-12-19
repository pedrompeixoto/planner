# Plan: recipes, meal plan, and ingredients on the shopping list

Status: **implemented 19 Dec 2026** (approved the same day).

The shopping list already exists (tab on Android, `5` on web). This adds recipes and a meal plan that fills it.

## What you get
- **Recipes:** name, which meals it suits (breakfast / lunch / dinner, any mix), ingredients one per line, and steps. Ingredients are for one dose, typed like shopping items: `500g flour #baking`.
- **Meals:** breakfast, lunch and dinner for each day. Open a meal to pick a recipe, get another random one, or mark it "Leftovers" or "Not cooking".
- **Android:** the Shop tab becomes **Meals** (fork and knife icon), with a switch at the top: `Plan · Shopping · Recipes`. It reopens on the one you used last, so in the store the list is one tap away. Today's "to buy" line opens Shopping directly.
- **Web:** there is room for separate screens, so `5` stays Shop, plus `6` Meals and `7` Recipes, with the usual list keys. Number counts then start at 8.
- **Today:** one line with today's meals, which opens Meals.

## Meals you don't cook
- **Leftovers** (don't want to cook): you eat the last cooked meal again, so that meal becomes 2 doses and its ingredients double. Two in a row make it 3 doses.
- "Last cooked meal" means the nearest earlier lunch or dinner; for a breakfast, the nearest earlier breakfast. It skips meals marked Not cooking.
- It follows changes: swap Monday's dinner and Tuesday's leftover lunch changes too. Meals show `Lasagne · 2 doses` and `Leftovers: Lasagne`.
- If that meal's day has already passed, the mark still works but adds nothing to the shopping list.
- **Not cooking** (eating out, delivery): no recipe and no ingredients, with an optional note such as "Pizza".
- You can set either mark before generating, and both survive Generate and Regenerate.

## Generating
- **Automatic:** every Friday it fills the next two Monday–Sunday weeks. On Fri 25 Dec that is 28 Dec – 10 Jan; the first of those weeks is normally planned already, so only the second is new.
- **By hand:** "Generate" asks for a start date (default: next Monday) and fills two weeks from it. Settings changes the weekday or turns automatic off.
- The first plan is always made by hand, so adding your first recipe doesn't fill two weeks with it.
- **Random, with few repeats:** a recipe can come up again, but at most 3 times in the two weeks, and never twice on one day. Leftovers don't count as a repeat.
- If there aren't enough recipes to stay within 3, the remaining meals stay empty and Meals says so: "4 breakfasts empty, add more recipes". Filling all 14 breakfasts takes at least 5 breakfast recipes.
- Generating only fills empty meals. "Regenerate" replaces the random ones and keeps past meals, the ones you chose and your marks.
- It runs on the phone's background sync, or when you open either app. It syncs first, so it can't overwrite a change made on the other device.

## Feeding the shopping list
- Generating, automatic or by hand, puts the ingredients for both weeks on the list straight away. You decide what to buy when.
- Each meal is added once. The next Friday only adds the newly planned week, and anything you bought or removed from the list stays off.
- The same ingredient adds up: 200 g + 300 g flour = 500 g (also g/kg and ml/l). Amounts that can't be added show as `2 + 500 g`. What you typed yourself is kept.
- Changing or marking a meal already on the list updates it: unbought ingredients that are no longer needed go, new ones and extra doses are added. Bought items don't come back.

## How it's built
- Two new synced records: `recipe`, and `meal` with id `meal:<date>:<slot>`, so two devices never create duplicates. Random picks are seeded by date, so both devices choose the same.
- A meal stores its kind (cook, leftovers, not cooking). Doses and what a leftover refers to are worked out from the plan, not stored.
- `shopItem` gains `needs` (amount per meal), which is what makes adding up and swapping safe.
- Logic and tests go in `shared/src/meals.ts`, ported to `core/Meals.kt` with the same test cases.

## Order of work
1. Commit the shopping list and UX changes still uncommitted in the repo, separately, so this starts clean.
2. Shared logic and tests, then the worker's new types, web screens, Android screens, Today line, specs and README.
3. Check: unit tests on both platforms, plus browser tests for generate, swap, both marks, shopping amounts and sync between two devices.
4. You deploy the worker before updating the apps; an old worker rejects the new records and sync stops.

Not in v1: cooking for more people, importing recipes from a link, skipping things you always have (salt, oil).

## Decided
- Shopping covers both weeks.
- Android has a single tab for all three, called Meals.
- With too few recipes, meals stay empty until you add enough and generate again (or the next Friday run).
