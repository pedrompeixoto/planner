// Amounts of things to buy and things at home: "2", "500 g", "1,5 l". Adds, multiplies and subtracts
// them; the same family of units adds up (g/kg, ml/l). Pure, shared by web and Android
// (android/.../core/Quantity.kt, same cases).

import type { Sizes } from './types'

/** unit → [the unit amounts are added in, how many of those it is] */
const UNIT: Record<string, [string, number]> = {
  '': ['', 1],
  mg: ['g', 0.001],
  g: ['g', 1],
  kg: ['g', 1000],
  ml: ['ml', 1],
  cl: ['ml', 10],
  dl: ['ml', 100],
  l: ['ml', 1000],
  lb: ['lb', 1],
  lbs: ['lb', 1],
  oz: ['oz', 1],
  tbsp: ['tbsp', 1],
  tsp: ['tsp', 1],
  cup: ['cup', 1],
  cups: ['cup', 1],
}
/** From 1000 on, shown in the bigger unit. */
const BIG: Record<string, string> = { g: 'kg', ml: 'l' }
/** Spoons in ml, to take them out of a bottle. */
const SPOON: Record<string, number> = { tbsp: 15, tsp: 5 }
/** Worth the same for anything, so never asked or stored. */
const KNOWN: Record<Sizes['base'], Record<string, number>> = { g: { lb: 453.6, oz: 28.35 }, ml: { ...SPOON, cup: 240 } }
const SEP = ' + '
const AMOUNT = /^(\d+(?:[.,]\d+)?)\s*(\p{L}[\p{L} .]*)?$/u
/** Units amounts are added in; any other word is counted as it is: "2 cans". */
const BASES = new Set(Object.values(UNIT).map(([base]) => base))
const singular = (word: string) =>
  /(ch|sh|x|ss)es$/.test(word) ? word.slice(0, -2) : word.length > 3 && /[^s]s$/.test(word) ? word.slice(0, -1) : word
const plural = (word: string) => word + (/(ch|sh|x|ss)$/.test(word) ? 'es' : 's')
/** Less than this is nothing (rounding). */
const NOTHING = 0.005

interface Amounts {
  /** per unit, in the order they first appear */
  sums: Map<string, number>
  /** what isn't a number with a unit: "a bunch" */
  texts: string[]
  /** units and texts in order, for showing */
  order: string[]
  comma: boolean
  /** counted words written in the plural: "cans" → can */
  plurals: Set<string>
}

function read(quantities: string[], spoonsAsMl = false): Amounts {
  const a: Amounts = { sums: new Map(), texts: [], order: [], comma: false, plurals: new Set() }
  for (const part of quantities.flatMap((q) => q.split(SEP))) {
    const t = part.trim()
    if (!t) continue
    const m = AMOUNT.exec(t)
    const word = (m?.[2] ?? '').toLowerCase().trim()
    let unit: [string, number] | null = m && (UNIT[word] ?? [singular(word), 1])
    if (unit && unit[0] !== word && !BASES.has(unit[0])) a.plurals.add(unit[0])
    if (!unit) {
      if (!a.texts.includes(t)) {
        a.texts.push(t)
        a.order.push('text:' + t)
      }
      continue
    }
    if (spoonsAsMl && SPOON[unit[0]]) unit = ['ml', SPOON[unit[0]]!]
    if (m![1]!.includes(',')) a.comma = true
    if (!a.sums.has(unit[0])) a.order.push('unit:' + unit[0])
    a.sums.set(unit[0], (a.sums.get(unit[0]) ?? 0) + +m![1]!.replace(',', '.') * unit[1])
  }
  return a
}

function number(n: number, unit: string, comma: boolean, plurals: Set<string>): string {
  const big = BIG[unit]
  const isBig = !!big && n >= 1000
  const s = String(isBig ? Math.round(n) / 1000 : Math.round(n * 100) / 100)
  const u = isBig ? big : n > 1 && plurals.has(unit) ? plural(unit) : unit
  return (comma ? s.replace('.', ',') : s) + (u ? ' ' + u : '')
}

const show = (a: Amounts): string =>
  a.order.map((k) => (k.startsWith('unit:') ? number(a.sums.get(k.slice(5))!, k.slice(5), a.comma, a.plurals) : k.slice(5))).join(SEP)

const ofSums = (entries: Iterable<[string, number]>, comma: boolean, plurals: Set<string>): string =>
  [...entries].filter(([, n]) => n >= NOTHING).map(([u, n]) => number(n, u, comma, plurals)).join(SEP)

/** 200 g + 300 g → "500 g"; amounts that don't add up stay apart: "2 + 500 g". Text is kept as it is. */
export const addQuantities = (quantities: string[]): string => show(read(quantities))

// ---- sizes: what a can, a cup or a piece of something is worth -------------------------

/** How many g or ml one of a unit is; undefined = not known. */
export function worth(unit: string, s: Sizes): number | undefined {
  if (unit === s.base) return 1
  return Object.hasOwn(s.each, unit) ? s.each[unit] : KNOWN[s.base][unit]
}

/** The units of some amounts ("cans" → can, "kg" → g), and amounts in words as they are, lowercase. */
export function unitsOf(quantities: string[]): string[] {
  const a = read(quantities)
  return [...new Set(a.order.map((k) => k.slice(5).toLowerCase()))]
}

const counted = (unit: string) => unit === '' || !BASES.has(unit)

/** What it's bought in: the unit of its pack if that's comparable. */
function buyUnit(s: Sizes, pack: string): string {
  const p = read([pack])
  const [unit] = p.sums.size === 1 && !p.texts.length ? p.sums.keys() : []
  if (unit !== undefined && worth(unit, s)) return unit
  return worth(s.unit, s) ? s.unit : s.base
}

/**
 * An amount in the unit it's bought in, rounded up unless `exact`: "2 + 500 g" → "6". What has no known
 * size stays apart, and without sizes the amount is as it was.
 */
export function inBuyUnit(quantity: string, s: Sizes | null | undefined, pack = '', exact = false): string {
  if (!s) return quantity
  const a = read([quantity])
  const unit = buyUnit(s, pack)
  const known = a.order.filter((k) => worth(k.slice(5).toLowerCase(), s))
  if (!known.length || (known.length === 1 && known[0] === 'unit:' + unit)) return quantity
  const total = known.reduce((n, k) => n + (k.startsWith('unit:') ? a.sums.get(k.slice(5))! : 1) * worth(k.slice(5).toLowerCase(), s)!, 0) / worth(unit, s)!
  const n = !exact && (counted(unit) || unit === s.base) ? Math.ceil(total - 1e-6) : total
  if (!a.sums.has(unit) && !BASES.has(unit)) a.plurals.add(unit)
  for (const k of known) if (k.startsWith('unit:')) a.sums.delete(k.slice(5))
  a.sums.set(unit, n)
  a.order = ['unit:' + unit, ...a.order.filter((k) => !known.includes(k))]
  return show(a)
}

const IN_WORDS = /^(a|an|half) \S/
const sizeLabel = (unit: string) => (IN_WORDS.test(unit) ? unit : `1 ${unit}`.trim())

/** "1 ≈ 125 g, 1 cup ≈ 120 g" */
export const describeSizes = (s: Sizes | null | undefined): string =>
  s ? Object.entries(s.each).map(([unit, n]) => `${sizeLabel(unit)} ≈ ${Math.round(n * 100) / 100} ${s.base}`).join(', ') : ''

const SIZE = /^(.*?)\s*[≈=~:]\s*(\d+(?:[.,]\d+)?)\s*(kg|g|ml|l)$/i

/** Reads what `describeSizes` writes ("=" is fine too). Nothing typed: null. Unreadable: undefined. */
export function parseSizes(text: string, was?: Sizes | null): Sizes | null | undefined {
  const parts = text.split(/[,;](?!\d)/).map((p) => p.trim()).filter(Boolean)
  if (!parts.length) return null
  const each: Record<string, number> = {}
  const bases = new Set<Sizes['base']>()
  for (const p of parts) {
    const m = SIZE.exec(p)
    if (!m) return undefined
    const [base, times] = UNIT[m[3]!.toLowerCase()]! as [Sizes['base'], number]
    const n = +m[2]!.replace(',', '.') * times
    const word = m[1]!.toLowerCase().replace(/\s+/g, ' ').trim()
    if (!n || !(IN_WORDS.test(word) || /^1(?![\d.,/])|^\p{L}/u.test(word))) return undefined
    const name = word.replace(/^1\s*/, '')
    each[IN_WORDS.test(word) ? word : (UNIT[name]?.[0] ?? singular(name))] = n
    bases.add(base)
  }
  const [base] = bases
  if (bases.size !== 1 || Object.hasOwn(each, base!)) return undefined
  const s: Sizes = { unit: was?.unit ?? base!, base: base!, each }
  return worth(s.unit, s) ? s : { ...s, unit: base! }
}

/** An amount `times` over: "500 g" × 2 → "1 kg". */
export function scaleQuantity(quantity: string, times: number): string {
  return times === 1 ? quantity : addQuantities(Array<string>(Math.max(0, times)).fill(quantity))
}

const onlySpoons = (a: Amounts) => a.sums.size > 0 && [...a.sums.keys()].every((u) => SPOON[u])

export interface Taken {
  /** still at home: null = nothing left */
  left: string | null
  used: string
  /** not covered: null = all there; "" = it's needed, no amount given */
  missing: string | null
}

/**
 * Takes `want` out of what's at home (`have`: null = none, "" or text = some, amount unknown, which
 * covers anything). Units that can't be compared, also not by `sizes`, stay missing, except spoons: any
 * amount covers them.
 */
export function takeQuantity(have: string | null, want: string, sizes?: Sizes | null): Taken {
  if (have === null) return { left: null, used: '', missing: want }
  const size = (unit: string) => (sizes ? worth(unit, sizes) : undefined)
  /** amounts in words with a known size count as that much */
  const amounts = (q: string, spoonsAsMl = false) => {
    const a = read([q], spoonsAsMl)
    for (const t of a.texts) {
      const n = size(t.toLowerCase())
      if (n) a.sums.set(sizes!.base, (a.sums.get(sizes!.base) ?? 0) + n)
    }
    a.texts = a.texts.filter((t) => !size(t.toLowerCase()))
    return a
  }
  let h = amounts(have)
  let w = amounts(want)
  if (h.texts.length || !h.sums.size || !w.sums.size) return { left: have, used: '', missing: null }
  const spoons = (a: Amounts) => [...a.sums.keys()].some((u) => SPOON[u])
  if ((h.sums.has('ml') && spoons(w)) || (w.sums.has('ml') && spoons(h)) || (spoons(h) && spoons(w))) {
    h = amounts(have, true)
    w = amounts(want, true)
  }
  const comma = h.comma || w.comma
  const plurals = new Set([...h.plurals, ...w.plurals])
  const used = new Map<string, number>()
  const missing = new Map<string, number>()
  const compared = new Set<string>()
  /** takes up to `n` of `unit` out of the `from` at home; returns what's still wanted */
  const take = (unit: string, n: number, from: string, rate: number) => {
    const there = h.sums.get(from)!
    const took = Math.min(there, n * rate)
    h.sums.set(from, there - took)
    used.set(from, (used.get(from) ?? 0) + took)
    compared.add(unit)
    return n - took / rate
  }
  // the same unit first, so that "2 + 500 g" at home gives the pieces for pieces
  for (const [unit, n] of w.sums) missing.set(unit, h.sums.has(unit) ? take(unit, n, unit, 1) : n)
  for (const [unit, n] of missing) {
    const one = size(unit)
    if (!one) continue
    let left = n
    for (const from of h.sums.keys()) if (from !== unit && size(from)) left = take(unit, left, from, one / size(from)!)
    missing.set(unit, left)
  }
  for (const unit of missing.keys()) if (SPOON[unit] && !compared.has(unit)) missing.delete(unit)
  return { left: ofSums(h.sums, comma, plurals) || null, used: ofSums(used, comma, plurals), missing: ofSums(missing, comma, plurals) || null }
}

/** What to buy for what's missing: whole packs ("300 g" in packs of "1 kg" → "1 kg"), whole pieces. */
export function roundToPack(missing: string, pack: string, sizes?: Sizes | null): string {
  const p = read([pack])
  if (!missing.trim()) return pack
  missing = inBuyUnit(missing, sizes, pack)
  let m = read([missing])
  if (p.sums.has('ml') && [...m.sums.keys()].some((u) => SPOON[u])) m = read([missing], true)
  const size = p.sums.size === 1 && !p.texts.length ? [...p.sums][0]! : null
  for (const [unit, n] of m.sums) {
    const one = size && size[0] === unit && size[1] > 0 ? size[1] : unit === '' || !BASES.has(unit) ? 1 : 0
    if (one) m.sums.set(unit, Math.ceil(n / one - 1e-9) * one)
  }
  return show({ ...m, comma: m.comma || p.comma, plurals: new Set([...m.plurals, ...p.plurals]) })
}

/** What's at home after adding `amount`. No amount, or only spoons of it: just "some". */
export function restock(have: string | null, amount: string, sizes?: Sizes | null): string {
  const a = read([amount])
  if ((!a.sums.size && !a.texts.length) || onlySpoons(a)) return have && read([have]).sums.size && onlySpoons(a) ? have : ''
  const sum = addQuantities([have ?? '', amount])
  return unitsOf([sum]).length > 1 ? inBuyUnit(sum, sizes, '', true) : sum
}
