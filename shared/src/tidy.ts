// Tidying the shopping list with the AI in the sync worker: which items to ask about, and what its answers
// change. The AI picks aisles, says which items are the same thing and what a can or a cup of something
// weighs; the sums are done here. Pure, shared by web, the worker (the request and answer types) and
// Android (android/.../core/Tidy.kt, same cases). See plans/organize-by-aisle.md.

import { addQuantities, describeSizes, inBuyUnit, unitsOf, worth } from './quantity'
import { newShopItem, normalizeShopName, shopRow, shopView, type Needs, type ShopDraft, type ShopItems } from './shop'
import type { ShopItem, Sizes } from './types'

/** Items per question. */
export const TIDY_MAX = 100
export const AISLE_MAX = 40

// ---- what the worker is asked and answers ------------------------------------------------

/** POST /aisles */
export interface AislesRequest {
  items: string[]
  /** the ones in use */
  aisles: string[]
}
export interface AislesResponse {
  /** per item, null = not sure */
  aisles: (string | null)[]
}

/** POST /review */
export interface ReviewRequestItem {
  title: string
  amount: string
  /** besides g and ml: "" = pieces, "can", "a bunch" */
  units: string[]
  pack: string
  /** its sizes are needed (they're also given for items to merge) */
  size: boolean
}
export interface ReviewRequest {
  items: ReviewRequestItem[]
}
export interface SizeAnswer extends Sizes {
  /** how it's usually sold: "500 ml", or "" */
  pack: string
}
export interface ReviewResponse {
  /** per item, null = none given */
  sizes: (SizeAnswer | null)[]
  /** the same thing under several names: positions in `items`, the name to keep first */
  merge: number[][]
}

// ---- aisles ----------------------------------------------------------------------------

/** The aisle as it's already written, or the new name; null if it's no answer. */
export function matchAisle(name: unknown, aisles: string[]): string | null {
  if (typeof name !== 'string') return null
  const s = name.replace(/\s+/g, ' ').trim()
  const k = normalizeShopName(s)
  if (!k || k === 'other' || s.length > AISLE_MAX) return null
  return aisles.find((a) => normalizeShopName(a) === k) ?? s.charAt(0).toUpperCase() + s.slice(1)
}

/** Items to buy that have no aisle, up to `TIDY_MAX`. */
export const withoutAisle = (items: ShopItems, needs: Needs) =>
  (shopView(items.values(), needs).aisles.find((a) => !a.name)?.items ?? []).slice(0, TIDY_MAX).map((r) => ({ id: r.id, title: r.title }))

/** Sets the aisles that came back, only on items still to buy without one. */
export function aisleWrites(ids: string[], aisles: (string | null)[], items: ShopItems, needs: Needs): ShopDraft[] {
  return ids.flatMap((id, i) => {
    const r = shopRow(items.get(id), needs.get(id))
    const aisle = aisles[i]
    return aisle && r && !r.item.inCart && !r.item.aisle ? [{ ...r.item, aisle }] : []
  })
}

// ---- the review: merging and sizes ---------------------------------------------------------

const KITCHEN = new Set(['cup', 'tbsp', 'tsp'])

/** An item on the list or at home, with the amounts of it there are. */
interface Candidate {
  id: string
  title: string
  amounts: string[]
  item: ShopItem | undefined
  listed: boolean
}

function candidate(id: string, items: ShopItems, needs: Needs): Candidate | null {
  const rec = items.get(id)
  const item = rec && !rec.deleted ? rec : undefined
  const row = shopRow(item, needs.get(id))
  const stock = item?.stock ?? null
  if (row?.item.inCart || (!row && stock === null)) return null
  const amounts = [item?.onList ? item.quantity : '', needs.get(id)?.quantity ?? '', stock ?? '', item?.pack ?? ''].filter(Boolean)
  return { id, title: row?.title ?? item!.title, amounts, item, listed: !!row }
}

/** Units of these amounts that don't compare with the others yet; empty if they add up. */
function unsized(amounts: string[], sizes: Sizes | null | undefined): string[] {
  const units = unitsOf(amounts)
  const open = units.filter((u) => !sizes || worth(u, sizes) === undefined)
  return units.length > 1 || KITCHEN.has(units[0] ?? '') ? open : []
}
const onlyKitchen = (amounts: string[]) => {
  const units = unitsOf(amounts)
  return units.length > 0 && units.every((u) => KITCHEN.has(u))
}

export interface ReviewAsk {
  /** what `items` of the request are, by position */
  ids: string[]
  request: ReviewRequest
}

/** What's to buy and what's at home (not the cart), the list first, up to `TIDY_MAX`. */
export function reviewAsk(items: ShopItems, needs: Needs): ReviewAsk {
  const listed = shopView(items.values(), needs).aisles.flatMap((a) => a.items.map((r) => r.id))
  const ids = [...new Set([...listed, ...items.keys()])]
  const all = ids.flatMap((id) => candidate(id, items, needs) ?? []).slice(0, TIDY_MAX)
  return {
    ids: all.map((c) => c.id),
    request: {
      items: all.map((c) => ({
        title: c.title,
        amount: shopRow(c.item, needs.get(c.id))?.amount ?? c.item?.stock ?? '',
        units: unitsOf(c.amounts).filter((u) => u !== 'g' && u !== 'ml' && !(c.item?.sizes && worth(u, c.item.sizes))),
        pack: c.item?.pack ?? '',
        size: c.listed && unsized(c.amounts, c.item?.sizes).length > 0,
      })),
    },
  }
}

/** One suggestion: items to merge (the first is kept), or one item whose amounts can add up. */
export interface ReviewLine {
  ids: string[]
  sizes: Sizes | null
  pack: string
}

/** What's known about sizes put together: the first says what it's bought in, the others fill in units. */
function joinSizes(all: (Sizes | null | undefined)[]): Sizes | null {
  const [first, ...rest] = all.filter((s): s is Sizes => !!s)
  if (!first) return null
  const each = { ...first.each }
  for (const s of rest) if (s.base === first.base) for (const [u, n] of Object.entries(s.each)) if (worth(u, { ...first, each }) === undefined) each[u] = n
  return { unit: first.unit, base: first.base, each }
}

/** The needs worked out again for changed items (merging moves them). */
export type NeedsOf = (items: ShopItems) => Needs

/** The suggestions in an answer that would change something. */
export function reviewLines(ask: ReviewAsk, answer: ReviewResponse, items: ShopItems, needsOf: NeedsOf): ReviewLine[] {
  const needs = needsOf(items)
  const given = new Map(ask.ids.map((id, i) => [id, answer.sizes[i] ?? null]))
  const lines: ReviewLine[] = []
  const taken = new Set<string>()
  const add = (ids: string[]) => {
    const cs = ids.map((id) => candidate(id, items, needs))
    if (cs.some((c) => !c) || !cs.some((c) => c!.listed)) return
    const amounts = cs.flatMap((c) => c!.amounts)
    const own = joinSizes(cs.map((c) => c!.item?.sizes))
    const answers = ids.map((id) => given.get(id))
    const wanted = unsized(amounts, own).length > 0
    const pack = cs.map((c) => c!.item?.pack).find(Boolean) ?? ''
    const line: ReviewLine = {
      ids,
      sizes: wanted ? joinSizes([own, ...answers]) : own,
      pack: pack || (wanted && onlyKitchen(amounts) ? (answers.find((s) => s?.pack)?.pack ?? '') : ''),
    }
    if (ids.length > 1) ids.forEach((id) => taken.add(id))
    else {
      const p = previewLine(line, items, needsOf)
      if (!p || p.after === p.before[0]!.amount) return
    }
    lines.push(line)
  }
  for (const group of answer.merge) {
    const ids = [...new Set(group.flatMap((i) => ask.ids[i] ?? []))]
    if (ids.length > 1 && !ids.some((id) => taken.has(id))) add(ids)
  }
  for (const [i, id] of ask.ids.entries()) if (!taken.has(id) && ask.request.items[i]!.size) add([id])
  return lines
}

/** Keeps another of the names. */
export const keepInLine = (line: ReviewLine, id: string): ReviewLine => ({ ...line, ids: [id, ...line.ids.filter((x) => x !== id)] })

/** What to write for a line; null if its items changed too much meanwhile (bought, in the cart, merged). */
export function reviewWrites(line: ReviewLine, items: ShopItems, needs: Needs, now: number): ShopDraft[] | null {
  const recs: ShopItem[] = []
  for (const id of line.ids) {
    const c = candidate(id, items, needs)
    if (!c || (c.item?.sameAs && line.ids.length > 1 && items.get(c.item.sameAs)?.deleted === false)) return null
    recs.push(c.item ?? { ...newShopItem(id, c.title, now), aisle: needs.get(id)?.aisle ?? '' })
  }
  const [main, ...others] = recs as [ShopItem, ...ShopItem[]]
  const first = (f: (it: ShopItem) => string | undefined) => recs.map(f).find(Boolean) ?? ''
  const listed = recs.filter((it) => it.onList)
  const stocks = recs.flatMap((it) => it.stock ?? [])
  // "some" at home stays "some"
  const stock = !stocks.length ? null : stocks.includes('') ? '' : addQuantities(stocks)
  const kept: ShopDraft = {
    ...main,
    sameAs: null,
    sizes: line.sizes,
    pack: line.pack,
    aisle: first((it) => it.aisle),
    note: first((it) => it.note),
    onList: listed.length > 0,
    quantity: listed.length ? addQuantities(listed.map((it) => it.quantity)) : first((it) => it.quantity),
    addedAt: Math.min(...(listed.length ? listed : [main]).map((it) => it.addedAt)),
    timesBought: recs.reduce((n, it) => n + it.timesBought, 0),
    stock: others.length && stock && unitsOf([stock]).length > 1 ? inBuyUnit(stock, line.sizes, '', true) : stock,
  }
  if (!others.length) return [{ ...main, sizes: line.sizes, pack: line.pack }]
  return [
    kept,
    ...others.map((it): ShopDraft => ({ ...it, onList: false, inCart: false, cartedAt: null, buying: null, stock: null, timesBought: 0, sameAs: main.id })),
  ]
}

/** All the lines as one change. `skipped`: lines whose items changed meanwhile. */
export function applyReview(lines: ReviewLine[], items: ShopItems, needsOf: NeedsOf, now: number): { drafts: ShopDraft[]; skipped: number } {
  const after = new Map(items)
  const drafts = new Map<string, ShopDraft>()
  let skipped = 0
  for (const line of lines) {
    const ds = reviewWrites(line, after, needsOf(after), now)
    if (!ds) skipped++
    for (const d of ds ?? []) {
      drafts.set(d.id, d)
      after.set(d.id, { updatedAt: 0, deviceId: '', ...d })
    }
  }
  return { drafts: [...drafts.values()], skipped }
}

export interface ReviewPreview {
  before: { id: string; title: string; amount: string }[]
  title: string
  after: string
  /** "1 can ≈ 400 g", to check and correct */
  sizes: string
}

/** A line as shown: "2 + 500 g" → "6". Null if it can't be applied any more. */
export function previewLine(line: ReviewLine, items: ShopItems, needsOf: NeedsOf): ReviewPreview | null {
  const shown = (map: ShopItems, needs: Needs, id: string, wasListed: boolean) => {
    const r = shopRow(map.get(id), needs.get(id))
    return r ? r.amount : wasListed ? 'enough at home' : `${map.get(id)?.stock || 'some'} at home`
  }
  const needs = needsOf(items)
  const ds = reviewWrites(line, items, needs, 0)
  if (!ds) return null
  const next = new Map(items)
  for (const d of ds) next.set(d.id, { updatedAt: 0, deviceId: '', ...d })
  return {
    before: line.ids.map((id) => ({ id, title: items.get(id)?.title ?? needs.get(id)!.title, amount: shown(items, needs, id, false) })),
    title: ds[0]!.title,
    after: shown(next, needsOf(next), line.ids[0]!, true),
    sizes: describeSizes(line.sizes),
  }
}
