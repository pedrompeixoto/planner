import { describe, expect, it } from 'vitest'
import { keyBetween, keysBetween } from '../src/sortkey'

describe('sortKey', () => {
  it('first key and appends stay short', () => {
    expect(keyBetween(null, null)).toBe('a0')
    let k = 'a0'
    for (let i = 0; i < 5000; i++) {
      const n = keyBetween(k, null)
      expect(n > k).toBe(true)
      k = n
    }
    expect(k.length).toBeLessThanOrEqual(4)
  })

  it('prepends stay ordered', () => {
    let k = 'a0'
    for (let i = 0; i < 1000; i++) {
      const n = keyBetween(null, k)
      expect(n < k).toBe(true)
      k = n
    }
  })

  it('inserts between repeatedly', () => {
    let a = 'a0'
    const b = 'a1'
    for (let i = 0; i < 200; i++) {
      const m = keyBetween(a, b)
      expect(a < m && m < b).toBe(true)
      a = m
    }
  })

  it('keysBetween gives n ordered keys', () => {
    const ks = keysBetween('a0', 'a1', 10)
    expect(ks).toHaveLength(10)
    const all = ['a0', ...ks, 'a1']
    for (let i = 1; i < all.length; i++) expect(all[i - 1]! < all[i]!).toBe(true)
  })

  it('rejects a >= b', () => {
    expect(() => keyBetween('a1', 'a0')).toThrow()
  })
})
