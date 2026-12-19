// Amounts of things to buy and things at home: "2", "500 g", "1,5 l". Adds, multiplies and subtracts
// them; the same family of units adds up (g/kg, ml/l). Pure, shared by web and Android
// (android/.../core/Quantity.kt, same cases).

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

const ofSums = (entries: [string, number][], comma: boolean, plurals: Set<string>): string =>
  entries.filter(([, n]) => n >= NOTHING).map(([u, n]) => number(n, u, comma, plurals)).join(SEP)

/** 200 g + 300 g → "500 g"; amounts that don't add up stay apart: "2 + 500 g". Text is kept as it is. */
export const addQuantities = (quantities: string[]): string => show(read(quantities))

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
 * covers anything). Units that can't be compared stay missing, except spoons: any amount covers them.
 */
export function takeQuantity(have: string | null, want: string): Taken {
  if (have === null) return { left: null, used: '', missing: want }
  let h = read([have])
  let w = read([want])
  if (h.texts.length || !h.sums.size || !w.sums.size) return { left: have, used: '', missing: null }
  const spoons = (a: Amounts) => [...a.sums.keys()].some((u) => SPOON[u])
  if ((h.sums.has('ml') && spoons(w)) || (w.sums.has('ml') && spoons(h)) || (spoons(h) && spoons(w))) {
    h = read([have], true)
    w = read([want], true)
  }
  const comma = h.comma || w.comma
  const plurals = new Set([...h.plurals, ...w.plurals])
  const used: [string, number][] = []
  const missing: [string, number][] = []
  for (const [unit, n] of w.sums) {
    const there = h.sums.get(unit)
    if (there === undefined) {
      if (!SPOON[unit]) missing.push([unit, n])
      continue
    }
    const took = Math.min(there, n)
    h.sums.set(unit, there - took)
    used.push([unit, took])
    missing.push([unit, n - took])
  }
  return { left: ofSums([...h.sums], comma, plurals) || null, used: ofSums(used, comma, plurals), missing: ofSums(missing, comma, plurals) || null }
}

/** What to buy for what's missing: whole packs ("300 g" in packs of "1 kg" → "1 kg"), whole pieces. */
export function roundToPack(missing: string, pack: string): string {
  let p = read([pack])
  if (!missing.trim()) return pack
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
export function restock(have: string | null, amount: string): string {
  const a = read([amount])
  if ((!a.sums.size && !a.texts.length) || onlySpoons(a)) return have && read([have]).sums.size && onlySpoons(a) ? have : ''
  return addQuantities([have ?? '', amount])
}
