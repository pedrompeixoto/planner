# Plan: what you have at home

Status: **implemented 19 Dec 2026** (approved the same day). Replaces how `recipes-and-meals.md` stored the shopping needs.

The shopping list becomes: what the planned meals need, minus what you have. A 1 kg bag of rice then covers several meals before rice shows up again.

## The list
- **Where:** a fourth part of Meals on Android (`Plan · Shopping · At home · Recipes`) and screen `8` on web.
- **Adding:** type it like a shopping item, `1 kg rice`. Change the amount any time.
- **Gone bad or finished:** remove it, or lower the amount. If coming meals need it, it goes back on the shopping list at once.
- **No amount** (salt, oil): it just counts as "have it" until you remove it.

## Buying
- Items in the cart move to At home when you clear it, or by themselves at the end of the day.
- **Pack size:** you need 300 g of rice but buy 1 kg. Set "I buy it in: 1 kg" once on the item. The list then shows `Rice 1 kg (need 300 g)`, and 1 kg goes to At home. Needing 1.2 kg shows 2 kg.
- With no pack size, the amount on the list is what gets added. You can correct it in the cart.
- Taking a planned ingredient off the list asks "Have it already?" and adds it to At home, so it doesn't come straight back.

## Using it up
- **Tick a meal as cooked** (on Today or in the plan) and its ingredients are taken out of At home, all doses included. Leftovers and Not cooking have nothing to tick.
- Unticking it, or changing the meal, puts them back.
- Meals still to cook, from today on, are what the shopping list counts. Yesterday's unticked meals stay visible in the plan so you can still tick them.
- Amounts never go below zero. Units that can't be compared (2 onions, 200 g onion) aren't subtracted, so the item stays on the list. Spoons do count against a bottle or bag: 2 tbsp of oil comes out of 1 l, and 1 tsp of salt is covered by any salt you have.

## How it's built
- `shopItem` gains `stock` and `pack`. The per-meal `needs` just built is replaced by working out the list from plan and stock. `meal` records what it used, so it's only taken out once across devices.
- Order: shared logic and tests, web, Android, specs, then the same browser and emulator checks.
- Best to install the new apps only after this, so the stored shopping data changes once.

## Decided
- Ingredients are used up when you tick the meal as cooked.
- At home collects only ingredients your recipes use, plus whatever you add there yourself.
