import { describe, expect, it } from 'vitest'
import { indexOccurrences } from '../src/agenda'
import { countInPeriod, streak } from '../src/habits'
import { fireTimes } from '../src/reminders'
import type { Habit, Reminder } from '../src/types'
import { item, occ, repeat } from './fixtures'

const habit: Habit = {
  type: 'habit', id: 'h', updatedAt: 1, deviceId: 'd', deleted: false,
  title: 'Gym', target: 3, period: 'week', archived: false, sortKey: 'a0', createdAt: 0,
}

describe('habits', () => {
  const dates = new Set(['2026-11-30', '2026-12-02', '2026-12-04', '2026-12-07', '2026-12-08', '2026-12-09', '2026-12-14'])
  it('counts the current week (Monday start)', () => {
    expect(countInPeriod('week', dates, '2026-12-20')).toBe(1)
    expect(countInPeriod('week', dates, '2026-12-13')).toBe(3)
    expect(countInPeriod('month', dates, '2026-12-01')).toBe(6)
  })
  it('streak counts finished periods; the current one only adds', () => {
    expect(streak(habit, dates, '2026-12-14')).toBe(2)
    expect(streak(habit, new Set([...dates, '2026-12-15', '2026-12-16']), '2026-12-16')).toBe(3)
    expect(streak(habit, new Set(['2026-11-30']), '2026-12-14')).toBe(0)
  })
})

const reminder = (p: Partial<Reminder>): Reminder => ({
  type: 'reminder', id: 'r', updatedAt: 1, deviceId: 'd', deleted: false,
  itemId: 'x', offsetMinutes: null, atTime: null, devices: ['web'], ...p,
})

describe('reminder fire times', () => {
  const TZ = 'Europe/Lisbon'
  const day = (d: number, h: number, m = 0) => Date.UTC(2026, 11, d, h, m)

  it('timed entry, 15 min before', () => {
    const it1 = item({ id: 'x', start: '09:30', end: '10:00' })
    const f = fireTimes(reminder({ offsetMinutes: 15 }), it1, undefined, '2026-12-14', '2026-12-14', day(14, 0), day(15, 0), TZ)
    expect(f.map((x) => x.fireAt)).toEqual([day(14, 9, 15)])
  })

  it('offset crossing midnight goes to the previous day', () => {
    const it1 = item({ id: 'x', date: '2026-12-15', start: '00:10', end: '01:00' })
    const f = fireTimes(reminder({ offsetMinutes: 30 }), it1, undefined, '2026-12-14', '2026-12-14', day(14, 0), day(15, 0), TZ)
    expect(f.map((x) => x.fireAt)).toEqual([day(14, 23, 40)])
  })

  it('day task at a time; skipped when done', () => {
    const it1 = item({ id: 'x' })
    const r = reminder({ atTime: '08:00' })
    expect(fireTimes(r, it1, undefined, '2026-12-14', '2026-12-14', day(14, 0), day(15, 0), TZ)).toHaveLength(1)
    expect(fireTimes(r, { ...it1, done: true }, undefined, '2026-12-14', '2026-12-14', day(14, 0), day(15, 0), TZ)).toHaveLength(0)
    expect(fireTimes({ ...r, deleted: true }, it1, undefined, '2026-12-14', '2026-12-14', day(14, 0), day(15, 0), TZ)).toHaveLength(0)
  })

  it('series: every occurrence, minus done/cancelled, following moves', () => {
    const s = item({ id: 'x', date: '2026-12-01', start: '18:00', end: '19:00', repeat: repeat({}) })
    const occs = indexOccurrences([
      occ(s, '2026-12-15', { cancelled: true }),
      occ(s, '2026-12-16', { done: true }),
      occ(s, '2026-12-17', { start: '07:00', end: '08:00' }),
    ]).get('x')
    const f = fireTimes(reminder({ offsetMinutes: 0 }), s, occs, '2026-12-14', '2026-12-17', day(14, 0), day(18, 0), TZ)
    expect(f.map((x) => x.fireAt)).toEqual([day(14, 18), day(17, 7)])
  })
})
