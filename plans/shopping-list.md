# Plan: shopping list

Status: **implemented 15 Dec 2026** (approved the same day). Differences from the plan are listed at the end. Questions answered with the proposals: fifth tab, alphabetical aisles, one list, just me.

## The idea in one paragraph

A grocery list you fill during the week and tick off in the store. Items are grouped by aisle
(Dairy, Produce, …) so the list follows your walk through the shop. Nothing you buy is ever
forgotten: a bought item leaves the list but stays known, so next time "mi" suggests "Milk"
with its aisle and usual quantity. One list, synced like everything else.

## What it looks like

**Android: a fifth tab, "Shop"** (cart icon), between Habits and the `+`. In a store you want it
one tap away, not inside another screen. With the slimmer dock, five tabs fit at ~62dp each.

```
Shop                                     ⋮
7 to buy
PRODUCE
  ○ Bananas
  ○ Tomatoes                      500 g
DAIRY
  ○ Milk                            2
  ○ Greek yogurt
OTHER
  ○ Batteries AA
IN THE CART (2)                    Clear
  ● Bread                             (struck through, grey)
  ● Eggs                           12
```

- Tap the circle (or the row) → into the cart: it drops to "In the cart", struck through.
  Tap again to take it back out. Swipe left → remove from the list (with Undo).
- **Clear** empties the cart: those items leave the list (kept for suggestions). The cart also
  empties itself at the end of the day, like completed todos.
- Long-press a row → sheet: name, quantity, aisle (chips of the aisles you've used + "New…"),
  note ("the lactose-free one"), Remove.
- `+` opens the dock's field, "Add to the list — try 2 milk". As you type, suggestions from
  past items appear above the field (most bought first): tap one to add it with its aisle and
  quantity. Adding keeps the field open, so you can add several in a row.
- `⋮` menu: "Clear the cart", "Uncheck all" (start over in the store).

**Web: screen `5` "Shop"**, same layout in one column (max 720px), same keys as the Todo list:

| Key | Action |
|---|---|
| `j` `k` `g` `G` | Move |
| `x` `Space` | In the cart / back on the list |
| `o` | Add (with suggestions; `Tab` takes the first) |
| `cc` / `Enter` | Rename / details panel (quantity, aisle, note) |
| `a` | Set aisle of the selected item (prompt with completion) |
| `dd` | Remove from the list (confirm, `u` undoes) |
| `C` | Clear the cart |
| `:buy milk` | Add from any screen |

Mouse: the same `⋯` row menu and `+ Add item` row as the other lists.

**Today:** one line under the habits when the list isn't empty — `🛒 7 to buy →` — opening Shop.
No items on Today itself.

## Typing an item

Plain text, with an optional quantity in front and an optional aisle after `#`:

| Typed | Item | Quantity | Aisle |
|---|---|---|---|
| `milk` | Milk | (last used) | (last used) |
| `2 milk` | Milk | 2 | (last used) |
| `500g flour` / `500 g flour` | Flour | 500 g | |
| `batteries AA #hardware` | Batteries AA | | Hardware |

- The first letter is capitalised; otherwise the text is kept as typed.
- An item you've had before (same name, ignoring case and accents) comes back as the **same
  item**, with its aisle and note. A quantity typed now replaces the old one.
- Adding something already on the list doesn't duplicate it: it flashes the existing row
  (and updates the quantity if you typed one).
- The preview line (from the UX work) shows `🛒 Milk · 2 · Dairy` while you type.

## Data model — one new record type

```ts
interface ShopItem extends Envelope {
  type: 'shopItem'
  id: string            // deterministic: `shop:${normalized name}` (lowercase, no accents, single spaces)
  title: string         // as shown: "Greek yogurt"
  quantity: string      // free text: "", "2", "500 g"
  aisle: string         // "" = Other
  note: string
  onList: boolean       // false = known item, not to buy now (feeds suggestions)
  inCart: boolean       // ticked in the store; only meaningful while onList
  cartedAt: number | null
  timesBought: number   // +1 each time it leaves the list from the cart; ranks suggestions
  addedAt: number       // last time it was put on the list; order within an aisle
  createdAt: number
}
```

- **Deterministic id**, like habit logs: adding "milk" on the phone and the laptop while
  offline converges on one record instead of two Milks.
- **Renaming** an item changes its id: it writes the new record and tombstones the old one,
  carrying over aisle, note and `timesBought`. Renaming onto an existing name merges into it.
- **Removing** from the list = `onList: false` (kept for suggestions). "Forget this item"
  in the sheet / `:forget` really deletes it (tombstone), for typos.
- **Order:** aisles alphabetically, "Other" last; items within an aisle by `addedAt` (newest last).
  No manual drag in v1 (see question 2).
- Cart auto-clear: on app start / day change, items with `inCart` and `cartedAt` before today
  get `onList: false, inCart: false, timesBought + 1`. Same rule on both platforms.

## Code

- **shared:** `ShopItem` in `types.ts` + `RECORD_TYPES`; `shop.ts` with `shopItemId(name)`,
  `parseShopInput(text) → {title, quantity?, aisle?}`, `shopView(items, today) → aisles + cart`,
  `suggest(items, text, limit)`, `clearCart(items, today)`. Tests for parsing, id normalisation
  (accents, case, spaces), grouping/order, suggestions ranking, auto-clear at day change.
- **Android:** port to `core/Shop.kt` with the same tests (as `Today.kt` was ported);
  `ui/ShopScreen.kt`, `Screen.SHOP`, `ic_cart` icon, the dock's field and suggestions row.
  Room needs no migration: records are stored as JSON by type.
- **Web:** `screens/Shop.tsx`, list model reusing the Todo list's cursor/keys, `:buy`, `:forget`,
  `5` to open, Settings/help updated.
- **Sync worker:** accepts the new type (it rejects unknown types today). **The worker must be
  deployed before the apps**, or the first synced shopping item is refused and retried.
  Android already skips records of a type it doesn't know, so an old phone build is safe. The
  web does **not**: `store.applyRemote` would fail on an unknown type, so a tab left open on the
  old version breaks its sync when the first item arrives. Fix in the same change: the web
  skips unknown types (and stops a whole pull from failing on one bad record). That tab still
  needs a reload to see the list.
- **Spec:** `data-model.md` (ShopItem), `keymap-web.md` (Shop section), README screenshots.

## Out of scope for v1

- Several lists (groceries vs hardware store), sharing the list with someone else,
  prices/totals, recipes → list, "every week" staples. See questions.

## Order of work

1. shared model + tests → 2. worker type + test → 3. web screen → 4. Android port + tests →
5. Android screen and dock tab → 6. Today line → 7. specs, README, e2e (add, suggest, tick,
clear, sync between two browsers).

## Questions

1. **Where on Android:** a fifth tab (proposed), or inside Todo as a "Tasks | Shopping" switch
   (keeps four tabs, one more tap in the store)?
2. **Aisle order:** alphabetical (proposed), or drag aisles into your shop's order once?
3. **One list or several?** (e.g. supermarket vs pharmacy). One list with aisles is proposed;
   several lists would add a list picker at the top.
4. **Sharing:** is this just for you, or should someone else (partner) be able to add to it?
   Today sync is single-user with one token, so sharing would be a separate, bigger piece.

## Changes during implementation

- **Web keys:** `a` already edits the title in every list, so the aisle is `#` (as in `#dairy`);
  `q` sets the quantity and `Enter` the note (one prompt each, no details panel). `:forget` and
  `:uncheck` added for the `⋮` actions.
- **`dd` doesn't ask first** on Shop: removing from the list keeps the item (it's still
  suggested) and `u` undoes it, so the y/n question would only slow down tidying the list.
  "Forget" (a real delete) is only in the `⋯` menu and `:forget`.
- **Cursor stays in place** when ticking (web `x`): the item moves to the cart and the cursor lands
  on the next one, so `x x x` ticks down the list in the store.
- **Web Today line** (`🛒 7 to buy →`) is mouse-only, not a cursor stop.
- **Android:** a swipe left removes from the list (Undo in the snackbar); the long-press sheet has
  Remove and Forget. Suggestions are chips above the field, with the preview line under them.
- **Web skips unknown record types** when loading and pulling (needed for this and future types).
