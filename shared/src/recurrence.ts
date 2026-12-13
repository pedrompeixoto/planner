// Expands a Repeat rule into dates. Ported to Kotlin on Android; both are checked
// against spec/recurrence-cases.json.

import {
  addDays,
  daysInMonth,
  diffDays,
  fromDay,
  isLeap,
  parts,
  startOfWeek,
  toDay,
  weekday,
  ymd,
} from './dates'
import type { LocalDate, Repeat } from './types'

export function normalizeRepeat(start: LocalDate, r: Repeat): Repeat {
  const weekdays =
    r.freq === 'weekly'
      ? [...new Set(r.weekdays.filter((d) => d >= 1 && d <= 7))].sort((a, b) => a - b)
      : []
  return {
    ...r,
    interval: Math.max(1, Math.floor(r.interval) || 1),
    weekdays: r.freq === 'weekly' && weekdays.length === 0 ? [weekday(start)] : weekdays,
  }
}

/**
 * For monthly `nthWeekday`: which weekday-of-month the start date is.
 * Returns 1–4, or -1 for "last" (the start is the last such weekday of its month).
 */
export function nthOfMonth(start: LocalDate): number {
  const [y, m, d] = parts(start)
  if (d + 7 > daysInMonth(y, m)) return -1
  return Math.ceil(d / 7)
}

function nthWeekdayOfMonth(y: number, m: number, wd: number, nth: number): LocalDate | null {
  const dim = daysInMonth(y, m)
  if (nth === -1) {
    const last = ymd(y, m, dim)
    return addDays(last, -((weekday(last) - wd + 7) % 7))
  }
  const first = ymd(y, m, 1)
  const day = 1 + ((wd - weekday(first) + 7) % 7) + (nth - 1) * 7
  return day <= dim ? ymd(y, m, day) : null
}

/** Dates of period `k` (k = 0 is the period containing the start), unfiltered. */
function periodDates(start: LocalDate, r: Repeat, k: number): LocalDate[] {
  const [y, m, d] = parts(start)
  switch (r.freq) {
    case 'daily':
      return [addDays(start, k * r.interval)]
    case 'weekly': {
      const monday = toDay(startOfWeek(start)) + 7 * k * r.interval
      return r.weekdays.map((wd) => fromDay(monday + wd - 1))
    }
    case 'monthly': {
      const total = y * 12 + (m - 1) + k * r.interval
      const ny = Math.floor(total / 12)
      const nm = (total % 12) + 1
      if (r.monthMode === 'nthWeekday') {
        const date = nthWeekdayOfMonth(ny, nm, weekday(start), nthOfMonth(start))
        return date ? [date] : []
      }
      return d <= daysInMonth(ny, nm) ? [ymd(ny, nm, d)] : []
    }
    case 'yearly': {
      const ny = y + k * r.interval
      if (m === 2 && d === 29 && !isLeap(ny)) return [ymd(ny, 2, 28)]
      return [ymd(ny, m, d)]
    }
  }
}

/** First date that period `k` can contain; increasing in k. */
function periodFloor(start: LocalDate, r: Repeat, k: number): LocalDate {
  const [y, m] = parts(start)
  switch (r.freq) {
    case 'daily':
      return addDays(start, k * r.interval)
    case 'weekly':
      return addDays(startOfWeek(start), 7 * k * r.interval)
    case 'monthly': {
      const total = y * 12 + (m - 1) + k * r.interval
      return ymd(Math.floor(total / 12), (total % 12) + 1, 1)
    }
    case 'yearly':
      return ymd(y + k * r.interval, 1, 1)
  }
}

/** A period index at or before the one containing `from` (only valid without `count`). */
function periodNear(start: LocalDate, r: Repeat, from: LocalDate): number {
  if (from <= start) return 0
  const [y, m] = parts(start)
  const [fy, fm] = parts(from)
  let k: number
  switch (r.freq) {
    case 'daily':
      k = diffDays(from, start) / r.interval
      break
    case 'weekly':
      k = diffDays(startOfWeek(from), startOfWeek(start)) / 7 / r.interval
      break
    case 'monthly':
      k = (fy * 12 + fm - (y * 12 + m)) / r.interval
      break
    case 'yearly':
      k = (fy - y) / r.interval
      break
  }
  return Math.max(0, Math.floor(k) - 1)
}

/**
 * Dates the rule produces within [from, to], inclusive, in order.
 * The series' first occurrence is `start` itself only if it matches the rule
 * (a weekly Mon+Wed series starting on a Tuesday begins on Wednesday).
 */
export function expand(start: LocalDate, repeat: Repeat, from: LocalDate, to: LocalDate): LocalDate[] {
  const r = normalizeRepeat(start, repeat)
  const out: LocalDate[] = []
  if (to < from || to < start) return out
  const last = r.until && r.until < to ? r.until : to
  const count = r.count != null && r.count > 0 ? r.count : null
  let seen = 0
  let k = count == null ? periodNear(start, r, from) : 0
  for (; ; k++) {
    if (periodFloor(start, r, k) > last) break
    for (const date of periodDates(start, r, k)) {
      if (date < start) continue
      if (date > last) return out
      seen++
      if (date >= from) out.push(date)
      if (count != null && seen >= count) return out
    }
  }
  return out
}

/** Does the rule produce `date`? */
export const occursOn = (start: LocalDate, repeat: Repeat, date: LocalDate) =>
  expand(start, repeat, date, date).length === 1

/** The last date the rule produces before `before` (exclusive), searching back `maxDays`. */
export function lastBefore(start: LocalDate, repeat: Repeat, before: LocalDate, maxDays: number): LocalDate | null {
  const dates = expand(start, repeat, addDays(before, -maxDays), addDays(before, -1))
  return dates.length ? dates[dates.length - 1]! : null
}

/** Rough period length in days, used to size look-back windows. */
export function periodDays(repeat: Repeat): number {
  const i = Math.max(1, repeat.interval)
  switch (repeat.freq) {
    case 'daily':
      return i
    case 'weekly':
      return 7 * i
    case 'monthly':
      return 31 * i
    case 'yearly':
      return 366 * i
  }
}
