// The shopping list and what's at home. The list is what you added plus what the planned meals need
// and isn't at home, grouped by aisle, with a cart you tick into in the store. Buying an ingredient of
// a recipe puts it at home. Every item ever bought is remembered for suggestions. Pure, shared by web and Android (android/.../core/Shop.kt).
// See spec/data-model.md "ShopItem" and plans/shopping-list.md.

import { addQuantities, inBuyUnit, restock, roundToPack, takeQuantity } from './quantity'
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

export type ShopItems = ReadonlyMap<string, ShopItem>
export const NO_ITEMS: ShopItems = new Map()

/**
 * The item an id stands for: itself, or the one it was merged into (`sameAs`). A merge ends when that one
 * is forgotten. Two devices that merged the same two the other way round agree on one of them.
 */
export function mainItemId(items: ShopItems, id: string): string {
  const path = [id]
  for (;;) {
    const at = path[path.length - 1]!
    const it = items.get(at)
    const next = it && !it.deleted ? it.sameAs : null
    const to = next ? items.get(next) : undefined
    if (!to || to.deleted) return at
    const loop = path.indexOf(to.id)
    if (loop >= 0) return path.slice(loop).sort()[0]!
    path.push(to.id)
  }
}

/** The record for a typed name, following merges. */
export const findShopItem = (items: ShopItems, name: string): ShopItem | undefined => items.get(mainItemId(items, shopItemId(name)))

/** The items merged into this one. */
export const mergedInto = (items: ShopItems, id: string): ShopItem[] =>
  [...items.values()].filter((it) => !it.deleted && it.sameAs === id && it.id !== id)

/** Ends a merge: the name is an item of its own again. What was at home stays with the other. */
export const separate = (it: ShopItem): ShopDraft => ({ ...it, sameAs: null })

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
/** not the comma of 1,5 */
const COMMA = /,(?!\d)|(?<!\d),/
const COUNTED = /^(\d+(?:[.,]\d+)?)(\s*)(\p{L}[\p{L} .]*)?$/u

/** What stands before a comma, if it's an amount: "500g" → "500 g", "2 cans", "a pinch"; else null. */
function amountOnly(text: string): string | null {
  const t = text.trim().replace(/\s+/g, ' ')
  if (/^(a|an|half) \S/i.test(t)) return t.toLowerCase()
  const m = COUNTED.exec(t)
  if (!m) return null
  const words = (m[3] ?? '').toLowerCase()
  if (!words || words === 'x') return m[1]!
  if (UNITS.includes(words)) return `${m[1]} ${words}`
  // "7up" is a name, and so is "500 g chicken" in "500 g chicken, diced"
  return m[2] && !UNITS.includes(words.split(' ')[0]!) ? `${m[1]} ${words}` : null
}

/**
 * `2 milk` → Milk ×2; `500g flour` → Flour, "500 g"; `batteries #hardware` → aisle Hardware.
 * A number glued to a word ("7up") is part of the name. A comma splits them too, with any word for the
 * amount and in either order: `2 cans, tomatoes`, `tomatoes, 2 cans`.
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
  const comma = COMMA.exec(s)
  const sides = comma ? [s.slice(0, comma.index).trim(), s.slice(comma.index + 1).trim()] : []
  const before = sides[1] ? amountOnly(sides[0]!) : null
  const after = sides[0] && before === null && /^\d/.test(sides[1] ?? '') ? amountOnly(sides[1]!) : null
  const q = QTY.exec(s)
  if (before !== null || after !== null) {
    quantity = before ?? after
    s = before !== null ? sides[1]! : sides[0]!
  } else if (q) {
    const unit = q[2]?.toLowerCase()
    quantity = unit && unit !== 'x' ? `${q[1]} ${unit}` : (q[1] ?? '')
    s = s.slice(q[0].length)
  }
  const title = capitalize(s.replace(/\s+/g, ' ').trim()).slice(0, SHOP_TITLE_MAX)
  return { title, quantity, aisle }
}

/** As typed, or the item's own name if what's typed was merged into it. */
const titleFor = (typed: string, known: ShopItem | undefined) => (known && known.id !== shopItemId(typed) ? known.title : typed)

/** The preview line while typing: "🛒 Milk · 2 · Dairy". */
export function describeShopInput(text: string, existing?: ShopItem): string {
  const p = parseShopInput(text)
  if (!p.title) return ''
  const known = existing && !existing.deleted ? existing : undefined
  const qty = p.quantity ?? known?.quantity ?? ''
  const aisle = p.aisle ?? known?.aisle ?? ''
  return ['🛒 ' + titleFor(p.title, known), qty, aisle].filter(Boolean).join(' · ')
}

/** Something the planned meals need, in total: see `mealNeeds` in meals.ts. `id` = its shopping item. */
export interface Ingredient {
  id: string
  title: string
  quantity: string
  aisle: string
}
export type Needs = ReadonlyMap<string, Ingredient>
const NO_NEEDS: Needs = new Map()

/** A line of the list. */
export interface ShopRow {
  id: string
  title: string
  /** the record; made up here (not stored yet) when only the meals want it */
  item: ShopItem
  /** how much to buy, in whole packs */
  amount: string
  /** what the meals need that isn't at home; null = nothing */
  missing: string | null
}

export interface Aisle<T> {
  /** as first written, "" = Other */
  name: string
  items: T[]
}

export interface ShopView {
  /** items to buy, grouped by aisle: alphabetical, "Other" last; oldest added first */
  aisles: Aisle<ShopRow>[]
  /** ticked in the store, in the order they went in */
  cart: ShopRow[]
  toBuy: number
}

export const newShopItem = (id: string, title: string, now: number): ShopItem => ({
  type: 'shopItem',
  id,
  updatedAt: 0,
  deviceId: '',
  deleted: false,
  title,
  quantity: '',
  aisle: '',
  note: '',
  onList: false,
  inCart: false,
  cartedAt: null,
  timesBought: 0,
  addedAt: now,
  createdAt: now,
  stock: null,
  pack: '',
  buying: null,
  sizes: null,
  sameAs: null,
})

/** The line for an item and / or a need; null when there's nothing to buy. */
export function shopRow(record: ShopItem | undefined, need: Ingredient | undefined): ShopRow | null {
  const known = record && !record.deleted ? record : undefined
  if (!known && !need) return null
  const short = need ? takeQuantity(known?.stock ?? null, need.quantity, known?.sizes).missing : null
  const item = known ?? { ...newShopItem(need!.id, need!.title, 0), aisle: need!.aisle }
  if (!item.onList && !item.inCart && short === null) return null
  const pack = item.pack ?? ''
  const missing = short && inBuyUnit(short, item.sizes, pack)
  const amount = item.inCart
    ? (item.buying ?? item.quantity)
    : addQuantities([item.onList ? inBuyUnit(item.quantity, item.sizes, pack) : '', missing === null ? '' : roundToPack(missing, pack, item.sizes)])
  return { id: item.id, title: item.title, item: item.aisle || !need?.aisle ? item : { ...item, aisle: need.aisle }, amount, missing }
}

const byAisle = <T>(rows: T[], of: (r: T) => ShopItem, order: (a: T, b: T) => number): Aisle<T>[] => {
  const groups = new Map<string, Aisle<T>>()
  for (const r of rows) {
    const key = normalizeShopName(of(r).aisle)
    let g = groups.get(key)
    if (!g) groups.set(key, (g = { name: of(r).aisle.trim(), items: [] }))
    g.items.push(r)
  }
  return [...groups.entries()].sort(([a], [b]) => (a === '' ? 1 : b === '' ? -1 : a.localeCompare(b))).map(([, g]) => ({ ...g, items: g.items.sort(order) }))
}

export function shopView(items: Iterable<ShopItem>, needs: Needs = NO_NEEDS): ShopView {
  const rows: ShopRow[] = []
  const seen = new Set<string>()
  for (const it of items) {
    seen.add(it.id)
    const r = shopRow(it, needs.get(it.id))
    if (r) rows.push(r)
  }
  for (const n of needs.values()) if (!seen.has(n.id)) rows.push(shopRow(undefined, n)!)
  const byAdded = (a: ShopRow, b: ShopRow) => a.item.addedAt - b.item.addedAt || a.title.localeCompare(b.title)
  const toBuy = rows.filter((r) => !r.item.inCart)
  const cart = rows.filter((r) => r.item.inCart).sort((a, b) => (a.item.cartedAt ?? 0) - (b.item.cartedAt ?? 0) || byAdded(a, b))
  return { aisles: byAisle(toBuy, (r) => r.item, byAdded), cart, toBuy: toBuy.length }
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
    if (it.deleted || it.onList || it.sameAs) continue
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
 * `existing` is the record for that name, if any (`findShopItem`).
 */
export function addToShopList(text: string, existing: ShopItem | undefined, now: number): AddResult {
  const p = parseShopInput(text)
  const known = existing && !existing.deleted ? existing : undefined
  const id = known?.id ?? shopItemId(p.title)
  if (!p.title) return { draft: null, already: false, id }
  if (known?.onList) {
    const changed = (p.quantity !== null && p.quantity !== known.quantity) || (p.aisle !== null && p.aisle !== known.aisle)
    const draft = changed ? { ...known, quantity: p.quantity ?? known.quantity, aisle: p.aisle ?? known.aisle } : null
    return { draft, already: true, id }
  }
  if (known)
    return {
      draft: {
        ...known,
        title: titleFor(p.title, known),
        sameAs: null,
        quantity: p.quantity ?? known.quantity,
        aisle: p.aisle ?? known.aisle,
        onList: true,
        inCart: false,
        cartedAt: null,
        buying: null,
        addedAt: now,
      },
      already: false,
      id,
    }
  return {
    draft: { ...newShopItem(id, p.title, now), quantity: p.quantity ?? '', aisle: p.aisle ?? '', onList: true },
    already: false,
    id,
  }
}

/** Into the cart (`buying` = how much) / back on the list. */
export const toggleCart = (it: ShopItem, now: number, buying: string = it.quantity): ShopDraft =>
  it.inCart ? { ...it, inCart: false, cartedAt: null, buying: null } : { ...it, inCart: true, cartedAt: now, buying }

/** Off the list without buying it (kept for suggestions). What the meals need comes back: see `haveAtHome`. */
export const removeFromShopList = (it: ShopItem): ShopDraft => ({ ...it, onList: false, inCart: false, cartedAt: null, buying: null })

/** Off the list because it's there already: what the meals miss is added to what's at home. */
export const haveAtHome = (r: ShopRow): ShopDraft => ({
  ...removeFromShopList(r.item),
  stock: r.missing === null ? (r.item.stock ?? null) : restock(r.item.stock ?? null, r.missing, r.item.sizes),
})

/** Bought: off the list, counted for suggestions, and at home if a recipe uses it (or it's kept there already). */
export function checkOut(it: ShopItem, ingredients: ReadonlySet<string>): ShopDraft {
  const keep = ingredients.has(it.id) || (it.stock ?? null) !== null
  return {
    ...removeFromShopList(it),
    timesBought: it.timesBought + 1,
    stock: keep ? restock(it.stock ?? null, it.buying ?? it.quantity, it.sizes) : null,
  }
}

const inCart = (items: Iterable<ShopItem>) => [...items].filter((it) => !it.deleted && it.inCart)

/** "Clear": everything in the cart is bought. `ingredients` = items your recipes use (`recipeItems`). */
export const clearCart = (items: Iterable<ShopItem>, ingredients: ReadonlySet<string>): ShopDraft[] =>
  inCart(items).map((it) => checkOut(it, ingredients))

/** The cart empties itself at the end of the day: items ticked before `startOfToday` (epoch ms). */
export const staleCart = (items: Iterable<ShopItem>, startOfToday: number, ingredients: ReadonlySet<string>): ShopDraft[] =>
  clearCart(inCart(items).filter((it) => (it.cartedAt ?? 0) < startOfToday), ingredients)

/** Back to "to buy" for everything in the cart (start over in the store). */
export const uncheckAll = (items: Iterable<ShopItem>): ShopDraft[] =>
  inCart(items).map((it) => ({ ...it, inCart: false, cartedAt: null, buying: null }))

/** The amount you can edit: in the cart, what you're buying; on the list, what you want besides the meals. */
export const rowQuantity = (r: ShopRow): string =>
  r.item.inCart ? (r.item.buying ?? r.item.quantity) : r.item.onList ? r.item.quantity : ''

export function setRowQuantity(r: ShopRow, quantity: string, now: number): ShopDraft {
  const q = quantity.trim()
  if (r.item.inCart) return { ...r.item, buying: q }
  if (r.missing === null) return { ...r.item, quantity: q }
  return q ? { ...r.item, onList: true, quantity: q, addedAt: r.item.onList ? r.item.addedAt : now } : { ...r.item, onList: false }
}

// ---- at home -----------------------------------------------------------------------

/** What's at home, by aisle and name. */
export function homeView(items: Iterable<ShopItem>): Aisle<ShopItem>[] {
  const home = [...items].filter((it) => !it.deleted && (it.stock ?? null) !== null)
  return byAisle(home, (it) => it, (a, b) => a.title.localeCompare(b.title))
}

/** "1 kg rice" put at home, on top of what's there; without an amount it's just "some". Null if nothing typed. */
export function addToHome(text: string, existing: ShopItem | undefined, now: number): ShopDraft | null {
  const p = parseShopInput(text)
  if (!p.title) return null
  const known = existing && !existing.deleted ? existing : newShopItem(shopItemId(p.title), p.title, now)
  const had = known.stock ?? null
  return { ...known, aisle: p.aisle ?? known.aisle, stock: p.quantity === null && had !== null ? had : restock(had, p.quantity ?? '', known.sizes) }
}

/** Corrects the amount at home ("" = some); null = gone, finished or thrown away. */
export const setStock = (it: ShopItem, stock: string | null): ShopDraft => ({ ...it, stock: stock === null ? null : addQuantities([stock]) })

export const setPack = (it: ShopItem, pack: string): ShopDraft => ({ ...it, pack: addQuantities([pack]) })

/**
 * Renaming changes the id (the id is the name). Writes the item under its new name and tombstones
 * the old record; renaming onto a known item merges the two, and what was merged into it follows.
 */
export function renameShopItem(it: ShopItem, title: string, items: ShopItems): ShopDraft[] {
  const name = capitalize(title.replace(/\s+/g, ' ').trim()).slice(0, SHOP_TITLE_MAX)
  if (!name) return []
  let id = shopItemId(name)
  if (id === it.id) return name === it.title ? [] : [{ ...it, title: name }]
  // a name merged into another item means that one, unless that's the item being renamed
  const main = mainItemId(items, id)
  if (main !== it.id) id = main
  const follow = mergedInto(items, it.id).filter((x) => x.id !== id).map((x): ShopDraft => ({ ...x, sameAs: id }))
  const gone = [{ ...it, deleted: true }, ...follow]
  const target = items.get(id)
  const t = target && !target.deleted ? target : undefined
  if (!t) return [{ ...it, id, title: name }, ...gone]
  const fromIt = it.onList || !t.onList
  const merged: ShopDraft = {
    ...t,
    title: titleFor(name, t),
    sameAs: null,
    sizes: it.sizes ?? t.sizes ?? null,
    quantity: it.quantity || t.quantity,
    aisle: it.aisle || t.aisle,
    note: it.note || t.note,
    onList: it.onList || t.onList,
    inCart: fromIt ? it.inCart : t.inCart,
    cartedAt: fromIt ? it.cartedAt : t.cartedAt,
    timesBought: it.timesBought + t.timesBought,
    stock: (it.stock ?? null) === null ? (t.stock ?? null) : (t.stock ?? null) === null ? it.stock : addQuantities([it.stock!, t.stock!]),
    pack: it.pack || t.pack,
    buying: fromIt ? it.buying : t.buying,
    addedAt: fromIt ? it.addedAt : t.addedAt,
    createdAt: Math.min(it.createdAt, t.createdAt),
  }
  return [merged, ...gone]
}
