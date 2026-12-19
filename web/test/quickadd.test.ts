import { describe, expect, it } from 'vitest'
import { describeQuickAdd, describeRepeat, formatRepeat, parseQuickAdd, parseRepeat, parseReminder } from '../src/domain/quickadd'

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

// Same cases as android/.../core/QuickAddDescribeTest.kt
describe('describeQuickAdd', () => {
  const d = (s: string) => describeQuickAdd(s, '2026-12-14')
  it('plain titles describe nothing', () => {
    expect(d('Call mum')).toEqual({ parts: [], problems: [] })
  })
  it('time, reminder, repeat, rollover', () => {
    expect(d('9:30-10:30 Call @-10 *mon,wed !r').parts).toEqual(['🕘 09:30–10:30', '🔔 10 min before', '↻ every Mon, Wed', 'rolls over'])
    expect(d('14:00 Dentist @0').parts).toEqual(['🕘 14:00–15:00', '🔔 at start'])
    expect(d('Pay rent @9:30 *monthly !nr').parts).toEqual(['🔔 at 09:30', '↻ monthly', "doesn't roll over"])
    expect(d('Standup *weekdays @-60').parts).toEqual(['🔔 1 h before', '↻ weekdays'])
    expect(d('Swim *2w thu').parts).toEqual(['↻ every 2 weeks on Thu'])
    expect(d('Stretch *daily').parts).toEqual(['↻ every day'])
    expect(describeRepeat(parseRepeat('daily x10', '2026-12-14')!)).toBe('every day ×10')
    expect(describeRepeat(parseRepeat('monthly nth until 2027-06-30', '2026-12-14')!)).toBe('monthly (same weekday) until 2027-06-30')
  })
  it('codes it cannot read are problems and stay in the title', () => {
    expect(d('Call @-1x').problems).toEqual(["can't read '@-1x'"])
    expect(d('Gym *someday').problems).toEqual(["can't read '*someday'"])
    expect(d('Gym !x').problems).toEqual(["can't read '!x'"])
  })
})
