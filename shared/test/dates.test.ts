import { describe, expect, it } from 'vitest'
import {
  addDays,
  addMonths,
  fromMinutes,
  isLocalDate,
  isLocalTime,
  startOfWeek,
  today,
  toMinutes,
  weekday,
  zonedToEpoch,
} from '../src/dates'

describe('dates', () => {
  it('weekday is 1 = Monday … 7 = Sunday', () => {
    expect(weekday('2026-12-14')).toBe(1)
    expect(weekday('2026-12-20')).toBe(7)
    expect(weekday('1970-01-01')).toBe(4)
    expect(weekday('1969-12-29')).toBe(1)
  })

  it('weeks start on Monday', () => {
    expect(startOfWeek('2026-12-20')).toBe('2026-12-14')
    expect(startOfWeek('2026-12-14')).toBe('2026-12-14')
  })

  it('adds days and months', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(addDays('2024-03-01', -1)).toBe('2024-02-29')
    expect(addMonths('2027-01-31', 1)).toBe('2027-02-28')
    expect(addMonths('2027-01-15', -1)).toBe('2026-12-15')
  })

  it('validates and converts', () => {
    expect(isLocalDate('2026-02-29')).toBe(false)
    expect(isLocalDate('2028-02-29')).toBe(true)
    expect(isLocalTime('24:00')).toBe(false)
    expect(isLocalTime('09:30')).toBe(true)
    expect(toMinutes('14:15')).toBe(855)
    expect(fromMinutes(855)).toBe('14:15')
  })

  it('today in a zone', () => {
    const t = Date.UTC(2026, 11, 13, 23, 30)
    expect(today('Europe/Lisbon', t)).toBe('2026-12-13')
    expect(today('Asia/Tokyo', t)).toBe('2026-12-14')
    expect(today('America/New_York', t)).toBe('2026-12-13')
  })

  it('zonedToEpoch handles offsets and DST', () => {
    expect(zonedToEpoch('2026-12-14', '09:30', 'Europe/Lisbon')).toBe(Date.UTC(2026, 11, 14, 9, 30))
    expect(zonedToEpoch('2026-07-14', '09:30', 'Europe/Lisbon')).toBe(Date.UTC(2026, 6, 14, 8, 30))
    expect(zonedToEpoch('2026-12-14', '09:30', 'America/New_York')).toBe(Date.UTC(2026, 11, 14, 14, 30))
    // spring forward, Lisbon 2026-03-29 01:00 → 02:00: 01:30 doesn't exist
    expect(zonedToEpoch('2026-03-29', '01:30', 'Europe/Lisbon')).toBe(Date.UTC(2026, 2, 29, 1, 30))
    // fall back, Lisbon 2026-10-25 02:00 → 01:00: 01:30 happens twice, take the first
    expect(zonedToEpoch('2026-10-25', '01:30', 'Europe/Lisbon')).toBe(Date.UTC(2026, 9, 25, 0, 30))
  })
})
