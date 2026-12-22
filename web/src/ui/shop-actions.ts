// Shopping-list writes shared by the Shop screen, `:buy` and the app's day-change cleanup.

import { addToHome, addToShopList, findShopItem, mergedInto, parseShopInput, separate, staleCart, type ShopItem } from '@planner/shared'
import { untrack } from 'solid-js'
import { store } from '../core/app'
import { ingredientIds } from './meal-actions'
import type { MenuItem } from './RowMenu'
import { flash } from './state'

/** The item a typed name means: the one it was merged into, if it was. */
export const itemNamed = (name: string): ShopItem | undefined => untrack(() => findShopItem(store.map('shopItem'), name))

/** Menu entries that end the merges into an item. */
export const separateMenu = (id: string): MenuItem[] =>
  mergedInto(store.map('shopItem'), id).map((x) => ({
    label: `Separate ${x.title}`,
    run: () => {
      store.commit([separate(x)], 'separate')
      flash(`${x.title} is an item of its own again (u to undo)`)
    },
  }))

/** Puts typed text on the list; returns the item's id (null if nothing was typed). */
export function addShopText(text: string): string | null {
  const p = parseShopInput(text)
  if (!p.title) return null
  const known = itemNamed(p.title)
  const r = addToShopList(text, known, Date.now())
  const title = r.draft?.title ?? known?.title ?? p.title
  if (r.draft) store.commit([r.draft], r.already ? 'quantity' : 'add to list')
  if (r.already) flash(r.draft ? `${title} was already on the list: updated` : `${title} is already on the list`)
  return r.id
}

const startOfToday = () => {
  const d = new Date()
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
}

/** The cart empties itself at the end of the day (run at start and when the date changes). */
export function clearStaleCart() {
  const drafts = untrack(() => staleCart(store.map('shopItem').values(), startOfToday(), ingredientIds()))
  if (drafts.length) store.commit(drafts, 'cart cleared')
}

/** Puts typed text at home ("1 kg rice"); returns the item's id (null if nothing was typed). */
export function addHomeText(text: string): string | null {
  const draft = addToHome(text, itemNamed(parseShopInput(text).title), Date.now())
  if (draft) store.commit([draft], 'at home')
  return draft?.id ?? null
}
