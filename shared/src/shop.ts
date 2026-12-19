// The shopping list: one list grouped by aisle, a cart you tick into in the store, and every item
// ever bought remembered for suggestions. Pure, shared by web and Android (android/.../core/Shop.kt).
// See spec/data-model.md "ShopItem" and plans/shopping-list.md.

import { addQuantities, scaleQuantity } from './quantity'
import type { ShopItem } from './types'

/** A shopping item as written by a client (the store stamps updatedAt / deviceId). */
export type ShopDraft = Omit<ShopItem, 'updatedAt' | 'deviceId'> & Partial<Pick<ShopItem, 'updatedAt' | 'deviceId'>>

/** Longest name kept: the id must stay under the envelope's 200 characters. */
export const SHOP_TITLE_MAX = 120

const MARKS = /[̀-ͯ]/g

/** Lowercase, accents and extra spaces removed: "  Crème  Fraîche" → "creme fraiche". */
export function normalizeShopName(s: string): string {
  return s.normalize('NFD').replace(MARKS, '').toLowerCase().replace(/\s+/g, ' ').trim()
}

/** Same name → same record, so two devices adding "milk" offline converge on one item. */
export const shopItemId = (name: string) => `shop:${normalizeShopName(name).slice(0, SHOP_TITLE_MAX)}`

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

export interface ShopInput {
  title: string
  /** null = keep the item's last quantity */
  quantity: string | null
  /** null = keep the item's last aisle */
  aisle: string | null
}

const UNITS = ['g', 'kg', 'mg', 'ml', 'cl', 'dl', 'l', 'lb', 'lbs', 'oz', 'tbsp', 'tsp', 'cup', 'cups', 'x']
const QTY = new RegExp(`^(\\d+(?:[.,]\\d+)?)\\s*(${UNITS.join('|')})?\\s+(?=\\S)`, 'i')
const AISLE = /(?:^|\s)#([^\s#]+)/

/**
 * `2 milk` → Milk ×2; `500g flour` → Flour, "500 g"; `batteries #hardware` → aisle Hardware.
 * A number glued to a word ("7up") is part of the name.
 */
export function parseShopInput(text: string): ShopInput {
  let s = text.trim()
  let aisle: string | null = null
  const a = AISLE.exec(s)
  if (a) {
    aisle = capitalize((a[1] ?? '').replace(/[-_]+/g, ' ').trim())
    s = (s.slice(0, a.index) + s.slice(a.index + a[0].length)).trim()
  }
  let quantity: string | null = null
  const q = QTY.exec(s)
  if (q) {
    const unit = q[2]?.toLowerCase()
    quantity = unit && unit !== 'x' ? `${q[1]} ${unit}` : (q[1] ?? '')
    s = s.slice(q[0].length)
  }
  const title = capitalize(s.replace(/\s+/g, ' ').trim()).slice(0, SHOP_TITLE_MAX)
  return { title, quantity, aisle }
}

/** The preview line while typing: "🛒 Milk · 2 · Dairy". */
export function describeShopInput(text: string, existing?: ShopItem): string {
  const p = parseShopInput(text)
  if (!p.title) return ''
  const known = existing && !existing.deleted ? existing : undefined
  const qty = p.quantity ?? known?.quantity ?? ''
  const aisle = p.aisle ?? known?.aisle ?? ''
  return ['🛒 ' + p.title, qty, aisle].filter(Boolean).join(' · ')
}

/** Wanted by the meal plan (and not bought yet). */
export const hasNeeds = (it: ShopItem) => !!it.needs && Object.keys(it.needs).length > 0

/** On the list because you put it there, not only for the meal plan. */
export const isOwn = (it: ShopItem) => it.own !== false || !hasNeeds(it)

/** How much to buy: what you typed plus what the planned meals need ("2", "700 g", "2 + 500 g"). */
export function shopQuantity(it: ShopItem): string {
  if (!hasNeeds(it)) return it.quantity
  const needs = it.needs!
  const meals = Object.keys(needs).sort()
  return addQuantities([isOwn(it) ? it.quantity : '', ...meals.map((m) => scaleQuantity(needs[m]!.quantity, needs[m]!.doses))])
}

/** Your own quantity, to edit it: empty when only the meal plan wants the item. */
export const ownQuantity = (it: ShopItem) => (isOwn(it) ? it.quantity : '')

/** Sets your own quantity; what the meals need stays on top of it. */
export function setOwnQuantity(it: ShopItem, quantity: string): ShopDraft {
  if (!hasNeeds(it)) return { ...it, quantity }
  return quantity ? { ...it, quantity, own: true } : { ...it, own: false }
}

export interface ShopAisle {
  /** as first written, "" = Other */
  name: string
  items: ShopItem[]
}

export interface ShopView {
  /** items to buy, grouped by aisle: alphabetical, "Other" last; oldest added first */
  aisles: ShopAisle[]
  /** ticked in the store, in the order they went in */
  cart: ShopItem[]
  toBuy: number
}

export function shopView(items: Iterable<ShopItem>): ShopView {
  const groups = new Map<string, ShopAisle>()
  const cart: ShopItem[] = []
  for (const it of items) {
    if (it.deleted || !it.onList) continue
    if (it.inCart) {
      cart.push(it)
      continue
    }
    const key = normalizeShopName(it.aisle)
    let g = groups.get(key)
    if (!g) groups.set(key, (g = { name: it.aisle.trim(), items: [] }))
    g.items.push(it)
  }
  const byAdded = (a: ShopItem, b: ShopItem) => a.addedAt - b.addedAt || a.title.localeCompare(b.title)
  const aisles = [...groups.entries()]
    .sort(([a], [b]) => (a === '' ? 1 : b === '' ? -1 : a.localeCompare(b)))
    .map(([, g]) => ({ ...g, items: g.items.sort(byAdded) }))
  cart.sort((a, b) => (a.cartedAt ?? 0) - (b.cartedAt ?? 0) || byAdded(a, b))
  return { aisles, cart, toBuy: aisles.reduce((n, g) => n + g.items.length, 0) }
}

/** Aisles used by any known item, for the aisle picker. */
export function shopAisles(items: Iterable<ShopItem>): string[] {
  const seen = new Map<string, string>()
  for (const it of items) {
    const k = normalizeShopName(it.aisle)
    if (!it.deleted && k && !seen.has(k)) seen.set(k, it.aisle.trim())
  }
  return [...seen.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([, v]) => v)
}

/**
 * Known items that aren't on the list, matching what's typed (quantity and #aisle ignored):
 * names starting with it first, then any word starting with it; most bought first within each.
 */
export function suggestShopItems(items: Iterable<ShopItem>, text: string, limit = 5): ShopItem[] {
  const q = normalizeShopName(parseShopInput(text).title)
  if (!q) return []
  const scored: [number, ShopItem][] = []
  for (const it of items) {
    if (it.deleted || it.onList) continue
    const n = normalizeShopName(it.title)
    if (n === q) continue // typing it in full adds it anyway
    const rank = n.startsWith(q) ? 0 : n.split(' ').some((w) => w.startsWith(q)) ? 1 : -1
    if (rank >= 0) scored.push([rank, it])
  }
  return scored
    .sort(([ra, a], [rb, b]) => ra - rb || b.timesBought - a.timesBought || b.addedAt - a.addedAt || a.title.localeCompare(b.title))
    .slice(0, limit)
    .map(([, it]) => it)
}

export interface AddResult {
  /** what to write; null when nothing changes */
  draft: ShopDraft | null
  /** it was already on the list (the UI flashes that row) */
  already: boolean
  id: string
}

/**
 * Puts typed text on the list. A known item comes back with its aisle, quantity and note; one
 * already on the list isn't duplicated (only a typed quantity / aisle updates it).
 * `existing` is the record with id `shopItemId(title)`, if any.
 */
export function addToShopList(text: string, existing: ShopItem | undefined, now: number): AddResult {
  const p = parseShopInput(text)
  const id = shopItemId(p.title)
  if (!p.title) return { draft: null, already: false, id }
  const known = existing && !existing.deleted ? existing : undefined
  if (known?.onList) {
    // there only for the meals: now it's yours too, so it stays if the meal changes
    if (!isOwn(known))
      return { draft: { ...known, own: true, quantity: p.quantity ?? '', aisle: p.aisle ?? known.aisle }, already: true, id }
    const changed = (p.quantity !== null && p.quantity !== known.quantity) || (p.aisle !== null && p.aisle !== known.aisle)
    const draft = changed ? { ...known, quantity: p.quantity ?? known.quantity, aisle: p.aisle ?? known.aisle } : null
    return { draft, already: true, id }
  }
  if (known)
    return {
      draft: {
        ...known,
        title: p.title,
        quantity: p.quantity ?? known.quantity,
        aisle: p.aisle ?? known.aisle,
        onList: true,
        inCart: false,
        cartedAt: null,
        addedAt: now,
        needs: {},
        own: true,
      },
      already: false,
      id,
    }
  return {
    draft: {
      type: 'shopItem',
      id,
      deleted: false,
      title: p.title,
      quantity: p.quantity ?? '',
      aisle: p.aisle ?? '',
      note: '',
      onList: true,
      inCart: false,
      cartedAt: null,
      timesBought: 0,
      addedAt: now,
      createdAt: now,
      needs: {},
      own: true,
    },
    already: false,
    id,
  }
}

/** Into the cart / back on the list. */
export const toggleCart = (it: ShopItem, now: number): ShopDraft =>
  it.inCart ? { ...it, inCart: false, cartedAt: null } : { ...it, inCart: true, cartedAt: now }

/** Off the list without buying it (kept for suggestions). */
export const removeFromShopList = (it: ShopItem): ShopDraft => ({ ...it, onList: false, inCart: false, cartedAt: null, needs: {}, own: true })

/** Bought: off the list, counted for suggestions. */
export const checkOut = (it: ShopItem): ShopDraft => ({ ...it, onList: false, inCart: false, cartedAt: null, timesBought: it.timesBought + 1, needs: {}, own: true })

/** "Clear": everything in the cart is bought. */
export function clearCart(items: Iterable<ShopItem>): ShopDraft[] {
  const out: ShopDraft[] = []
  for (const it of items) if (!it.deleted && it.onList && it.inCart) out.push(checkOut(it))
  return out
}

/** The cart empties itself at the end of the day: items ticked before `startOfToday` (epoch ms). */
export function staleCart(items: Iterable<ShopItem>, startOfToday: number): ShopDraft[] {
  const out: ShopDraft[] = []
  for (const it of items) if (!it.deleted && it.onList && it.inCart && (it.cartedAt ?? 0) < startOfToday) out.push(checkOut(it))
  return out
}

/** Back to "to buy" for everything in the cart (start over in the store). */
export function uncheckAll(items: Iterable<ShopItem>): ShopDraft[] {
  const out: ShopDraft[] = []
  for (const it of items) if (!it.deleted && it.onList && it.inCart) out.push({ ...it, inCart: false, cartedAt: null })
  return out
}

/**
 * Renaming changes the id (the id is the name). Writes the item under its new name and tombstones
 * the old record; renaming onto a known item merges the two. `target` = record at the new id.
 */
export function renameShopItem(it: ShopItem, title: string, target: ShopItem | undefined): ShopDraft[] {
  const name = capitalize(title.replace(/\s+/g, ' ').trim()).slice(0, SHOP_TITLE_MAX)
  if (!name) return []
  const id = shopItemId(name)
  if (id === it.id) return name === it.title ? [] : [{ ...it, title: name }]
  const gone: ShopDraft = { ...it, deleted: true }
  const t = target && !target.deleted ? target : undefined
  if (!t) return [{ ...it, id, title: name }, gone]
  const fromIt = it.onList || !t.onList
  const own = (it.onList && isOwn(it)) || (t.onList && isOwn(t)) || !(hasNeeds(it) || hasNeeds(t))
  const merged: ShopDraft = {
    ...t,
    title: name,
    quantity: (isOwn(it) && it.quantity) || t.quantity,
    aisle: it.aisle || t.aisle,
    note: it.note || t.note,
    onList: it.onList || t.onList,
    inCart: fromIt ? it.inCart : t.inCart,
    cartedAt: fromIt ? it.cartedAt : t.cartedAt,
    timesBought: it.timesBought + t.timesBought,
    addedAt: fromIt ? it.addedAt : t.addedAt,
    createdAt: Math.min(it.createdAt, t.createdAt),
    needs: { ...t.needs, ...it.needs },
    own,
  }
  return [merged, gone]
}
