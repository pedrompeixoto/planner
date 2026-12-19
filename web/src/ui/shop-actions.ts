// Shopping-list writes shared by the Shop screen, `:buy` and the app's day-change cleanup.

import { addToShopList, parseShopInput, shopItemId, staleCart, type ShopItem } from '@planner/shared'
import { untrack } from 'solid-js'
import { store } from '../core/app'
import { flash } from './state'

/** Puts typed text on the list; returns the item's id (null if nothing was typed). */
export function addShopText(text: string): string | null {
  const p = parseShopInput(text)
  if (!p.title) return null
  const r = addToShopList(text, store.peek('shopItem', shopItemId(p.title)), Date.now())
  if (r.draft) store.commit([r.draft], r.already ? 'quantity' : 'add to list')
  if (r.already) flash(r.draft ? `${p.title} was already on the list: updated` : `${p.title} is already on the list`)
  return r.id
}

const startOfToday = () => {
  const d = new Date()
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
}

/** The cart empties itself at the end of the day (run at start and when the date changes). */
export function clearStaleCart() {
  const drafts = untrack(() => staleCart(store.map('shopItem').values(), startOfToday()))
  if (drafts.length) store.commit(drafts, 'cart cleared')
}

export const shopItems = (): ShopItem[] => store.live('shopItem')
