import { describe, expect, it } from 'vitest'
import { formatRepeat, parseQuickAdd, parseRepeat, parseReminder } from '../src/domain/quickadd'

const D = '2026-12-14' // a Monday

describe('quick-add', () => {
  it('day task', () => {
    expect(parseQuickAdd('Dentist', D)).toMatchObject({ title: 'Dentist', start: null, end: null })
  })
  it('timed', () => {
    expect(parseQuickAdd('14:00 Dentist', D)).toMatchObject({ title: 'Dentist', start: '14:00', end: '15:00' })
    expect(parseQuickAdd('14-15:30 Dentist', D)).toMatchObject({ start: '14:00', end: '15:30' })
    expect(parseQuickAdd('9:30 Call', D)).toMatchObject({ start: '09:30', end: '10:30' })
    expect(parseQuickAdd('2026 plans', D)).toMatchObject({ title: '2026 plans', start: null })
    expect(parseQuickAdd('15-14 nope', D)).toMatchObject({ title: '15-14 nope', start: null })
  })
  it('markers', () => {
    expect(parseQuickAdd('Pay rent !nr @9:30', D)).toMatchObject({
      title: 'Pay rent', rollover: false, reminder: { atTime: '09:30', offsetMinutes: null },
    })
    expect(parseQuickAdd('10:00 Sync @-15 !r', D)).toMatchObject({ rollover: true, reminder: { offsetMinutes: 15 } })
    expect(parseQuickAdd('email bob@x.com', D).title).toBe('email bob@x.com')
  })
  it('repeats', () => {
    expect(parseQuickAdd('Standup *weekdays', D).repeat).toMatchObject({ freq: 'weekly', weekdays: [1, 2, 3, 4, 5] })
    expect(parseQuickAdd('Gym *mon,wed', D).repeat).toMatchObject({ freq: 'weekly', weekdays: [1, 3] })
    expect(parseQuickAdd('1:1 *2w thu', D)).toMatchObject({ title: '1:1', repeat: { freq: 'weekly', interval: 2, weekdays: [4] } })
    expect(parseQuickAdd('Rent *monthly', D).repeat).toMatchObject({ freq: 'monthly', monthMode: 'dayOfMonth' })
    expect(parseQuickAdd('Review *monthly-nth', D).repeat).toMatchObject({ freq: 'monthly', monthMode: 'nthWeekday' })
    expect(parseQuickAdd('Bday *yearly', D).repeat).toMatchObject({ freq: 'yearly' })
    expect(parseQuickAdd('Star *nope', D)).toMatchObject({ title: 'Star *nope', repeat: null })
  })
})

describe('repeat spec', () => {
  it('parses and formats round trip', () => {
    for (const s of ['daily', 'weekdays', 'mon,wed', '2w thu', 'monthly', 'monthly nth', 'yearly', '3d', 'mon until 2027-06-30', 'daily x10']) {
      const r = parseRepeat(s, D)
      expect(r, s).not.toBe(null)
      expect(formatRepeat(r!)).toBe(s)
    }
    expect(parseRepeat('weekly', D)).toMatchObject({ weekdays: [1] })
    expect(parseRepeat('mon,wed until 2027-06-30', D)).toMatchObject({ until: '2027-06-30', count: null })
    expect(parseRepeat('nonsense', D)).toBe(null)
  })
  it('reminders', () => {
    expect(parseReminder('-15')).toEqual({ offsetMinutes: 15, atTime: null })
    expect(parseReminder('0')).toEqual({ offsetMinutes: 0, atTime: null })
    expect(parseReminder('9')).toEqual({ offsetMinutes: null, atTime: '09:00' })
    expect(parseReminder('x')).toBe(null)
  })
})
