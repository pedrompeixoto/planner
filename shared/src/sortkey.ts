// Fractional indexing (after rocicorp/fractional-indexing, CC0). Keys compare with
// plain code-unit order (`<`), never localeCompare. Ported to Kotlin on Android.

const DIGITS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz'
const ZERO = DIGITS[0]!
const SMALLEST_INT = 'A' + ZERO.repeat(26)

function midpoint(a: string, b: string | null): string {
  if (b !== null && a >= b) throw new Error(`sortKey: ${a} >= ${b}`)
  if (a.slice(-1) === ZERO || (b && b.slice(-1) === ZERO)) throw new Error('sortKey: trailing zero')
  if (b) {
    let n = 0
    while ((a[n] ?? ZERO) === b[n]) n++
    if (n > 0) return b.slice(0, n) + midpoint(a.slice(n), b.slice(n))
  }
  const digitA = a ? DIGITS.indexOf(a[0]!) : 0
  const digitB = b !== null ? DIGITS.indexOf(b[0]!) : DIGITS.length
  if (digitB - digitA > 1) return DIGITS[Math.round(0.5 * (digitA + digitB))]!
  if (b && b.length > 1) return b.slice(0, 1)
  return DIGITS[digitA]! + midpoint(a.slice(1), null)
}

function integerLength(head: string): number {
  if (head >= 'a' && head <= 'z') return head.charCodeAt(0) - 97 + 2
  if (head >= 'A' && head <= 'Z') return 90 - head.charCodeAt(0) + 2
  throw new Error(`sortKey: bad head ${head}`)
}

function integerPart(key: string): string {
  const len = integerLength(key[0]!)
  if (len > key.length) throw new Error(`sortKey: bad key ${key}`)
  return key.slice(0, len)
}

function increment(x: string): string | null {
  const head = x[0]!
  const digs = x.slice(1).split('')
  let carry = true
  for (let i = digs.length - 1; carry && i >= 0; i--) {
    const d = DIGITS.indexOf(digs[i]!) + 1
    if (d === DIGITS.length) digs[i] = ZERO
    else {
      digs[i] = DIGITS[d]!
      carry = false
    }
  }
  if (!carry) return head + digs.join('')
  if (head === 'Z') return 'a' + ZERO
  if (head === 'z') return null
  const h = String.fromCharCode(head.charCodeAt(0) + 1)
  if (h > 'a') digs.push(ZERO)
  else digs.pop()
  return h + digs.join('')
}

function decrement(x: string): string | null {
  const head = x[0]!
  const digs = x.slice(1).split('')
  const top = DIGITS[DIGITS.length - 1]!
  let borrow = true
  for (let i = digs.length - 1; borrow && i >= 0; i--) {
    const d = DIGITS.indexOf(digs[i]!) - 1
    if (d === -1) digs[i] = top
    else {
      digs[i] = DIGITS[d]!
      borrow = false
    }
  }
  if (!borrow) return head + digs.join('')
  if (head === 'a') return 'Z' + top
  if (head === 'A') return null
  const h = String.fromCharCode(head.charCodeAt(0) - 1)
  if (h < 'Z') digs.push(top)
  else digs.pop()
  return h + digs.join('')
}

/** A key strictly between a and b (null = open end). Requires a < b. */
export function keyBetween(a: string | null, b: string | null): string {
  if (a !== null && b !== null && a >= b) throw new Error(`sortKey: ${a} >= ${b}`)
  if (a === null) {
    if (b === null) return 'a' + ZERO
    const ib = integerPart(b)
    const fb = b.slice(ib.length)
    if (ib === SMALLEST_INT) return ib + midpoint('', fb)
    if (ib < b) return ib
    const r = decrement(ib)
    if (r === null) throw new Error('sortKey: cannot decrement')
    return r
  }
  if (b === null) {
    const ia = integerPart(a)
    const r = increment(ia)
    return r === null ? ia + midpoint(a.slice(ia.length), null) : r
  }
  const ia = integerPart(a)
  const ib = integerPart(b)
  if (ia === ib) return ia + midpoint(a.slice(ia.length), b.slice(ib.length))
  const r = increment(ia)
  if (r === null) throw new Error('sortKey: cannot increment')
  return r < b ? r : ia + midpoint(a.slice(ia.length), null)
}

/** n keys between a and b, evenly spread. */
export function keysBetween(a: string | null, b: string | null, n: number): string[] {
  if (n <= 0) return []
  if (n === 1) return [keyBetween(a, b)]
  const mid = Math.floor(n / 2)
  const c = keyBetween(a, b)
  return [...keysBetween(a, c, mid), c, ...keysBetween(c, b, n - mid - 1)]
}

export const compareKeys = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)
