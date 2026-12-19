// Amounts on the shopping list: "2", "500 g", "1,5 l". Adds and multiplies them; the same family of
// units adds up (g/kg, ml/l). Pure, shared by web and Android (android/.../core/Quantity.kt).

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
/** From this many on, shown in the bigger unit. */
const BIG: Record<string, string> = { g: 'kg', ml: 'l' }
const SEP = ' + '
const AMOUNT = /^(\d+(?:[.,]\d+)?)\s*([a-z]*)$/i

function format(n: number, unit: string, comma: boolean): string {
  const big = BIG[unit]
  const [v, u] = big && n >= 1000 ? [n / 1000, big] : [n, unit]
  const s = String(Math.round(v * 100) / 100)
  return (comma ? s.replace('.', ',') : s) + (u ? ' ' + u : '')
}

/** 200 g + 300 g → "500 g"; amounts that don't add up stay apart: "2 + 500 g". Text is kept as it is. */
export function addQuantities(quantities: string[]): string {
  const sums = new Map<string, number>()
  const order: string[] = [] // units and texts, as they first appear
  let comma = false
  for (const part of quantities.flatMap((q) => q.split(SEP))) {
    const t = part.trim()
    if (!t) continue
    const m = AMOUNT.exec(t)
    const unit = m && UNIT[m[2]!.toLowerCase()]
    if (!unit) {
      if (!order.includes('text:' + t)) order.push('text:' + t)
      continue
    }
    if (m[1]!.includes(',')) comma = true
    const key = 'unit:' + unit[0]
    if (!sums.has(key)) order.push(key)
    sums.set(key, (sums.get(key) ?? 0) + +m[1]!.replace(',', '.') * unit[1])
  }
  return order.map((k) => (k.startsWith('unit:') ? format(sums.get(k)!, k.slice(5), comma) : k.slice(5))).join(SEP)
}

/** An amount `times` over: "500 g" × 2 → "1 kg". */
export function scaleQuantity(quantity: string, times: number): string {
  return times === 1 ? quantity : addQuantities(Array<string>(Math.max(0, times)).fill(quantity))
}
