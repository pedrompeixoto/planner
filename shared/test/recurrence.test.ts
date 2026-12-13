import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { expand, lastBefore, nthOfMonth, occursOn } from '../src/recurrence'
import type { Repeat } from '../src/types'

interface Case {
  name: string
  start: string
  repeat: Repeat
  from: string
  to: string
  expected: string[]
}

const { cases } = JSON.parse(
  readFileSync(new URL('../../spec/recurrence-cases.json', import.meta.url), 'utf8'),
) as { cases: Case[] }

describe('spec/recurrence-cases.json', () => {
  for (const c of cases) {
    it(c.name, () => expect(expand(c.start, c.repeat, c.from, c.to)).toEqual(c.expected))
  }
})

const daily: Repeat = { freq: 'daily', interval: 1, weekdays: [], monthMode: 'dayOfMonth', until: null, count: null }

describe('recurrence helpers', () => {
  it('occursOn', () => {
    const weekly: Repeat = { ...daily, freq: 'weekly', weekdays: [1, 3] }
    expect(occursOn('2026-12-14', weekly, '2026-12-16')).toBe(true)
    expect(occursOn('2026-12-14', weekly, '2026-12-17')).toBe(false)
    expect(occursOn('2026-12-14', weekly, '2026-12-13')).toBe(false)
  })

  it('lastBefore', () => {
    expect(lastBefore('2026-12-01', { ...daily, interval: 7 }, '2026-12-20', 30)).toBe('2026-12-15')
    expect(lastBefore('2026-12-18', daily, '2026-12-18', 30)).toBe(null)
  })

  it('nthOfMonth', () => {
    expect(nthOfMonth('2026-12-14')).toBe(2)
    expect(nthOfMonth('2026-12-25')).toBe(-1)
    expect(nthOfMonth('2026-11-23')).toBe(4)
  })

  it('expands a daily series over many years quickly', () => {
    const t = performance.now()
    const r = expand('2000-01-01', daily, '2099-01-01', '2099-01-31')
    expect(r).toHaveLength(31)
    expect(performance.now() - t).toBeLessThan(20)
  })
})
