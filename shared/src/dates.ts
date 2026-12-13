// Pure local-date math on 'YYYY-MM-DD' strings. Dates are handled as day numbers
// (days since 1970-01-01) using UTC arithmetic, so DST never shifts a date.

import type { LocalDate, LocalTime } from './types'

const DAY_MS = 86_400_000

export function toDay(d: LocalDate): number {
  const y = +d.slice(0, 4)
  const m = +d.slice(5, 7)
  const day = +d.slice(8, 10)
  return Math.round(Date.UTC(y, m - 1, day) / DAY_MS)
}

export function fromDay(n: number): LocalDate {
  const dt = new Date(n * DAY_MS)
  return ymd(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate())
}

export function ymd(y: number, m: number, d: number): LocalDate {
  return `${String(y).padStart(4, '0')}-${pad2(m)}-${pad2(d)}`
}

export const pad2 = (n: number) => (n < 10 ? '0' : '') + n

export function parts(d: LocalDate): [y: number, m: number, d: number] {
  return [+d.slice(0, 4), +d.slice(5, 7), +d.slice(8, 10)]
}

export const addDays = (d: LocalDate, n: number) => fromDay(toDay(d) + n)
export const diffDays = (a: LocalDate, b: LocalDate) => toDay(a) - toDay(b)

/** 1 = Monday … 7 = Sunday */
export function weekday(d: LocalDate): number {
  // 1970-01-01 was a Thursday (4)
  return ((((toDay(d) + 3) % 7) + 7) % 7) + 1
}

/** Monday of the week containing d. */
export const startOfWeek = (d: LocalDate) => addDays(d, 1 - weekday(d))
export const startOfMonth = (d: LocalDate) => d.slice(0, 8) + '01'

export function daysInMonth(y: number, m: number): number {
  return new Date(Date.UTC(y, m, 0)).getUTCDate()
}

export const isLeap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0

/** Adds months, clamping the day (Jan 31 + 1 → Feb 28/29). */
export function addMonths(d: LocalDate, n: number): LocalDate {
  const [y, m, day] = parts(d)
  const total = y * 12 + (m - 1) + n
  const ny = Math.floor(total / 12)
  const nm = (total % 12) + 1
  return ymd(ny, nm, Math.min(day, daysInMonth(ny, nm)))
}

/** Today's local date on this device (or in an IANA zone). */
export function today(timeZone?: string, now = Date.now()): LocalDate {
  if (!timeZone) {
    const dt = new Date(now)
    return ymd(dt.getFullYear(), dt.getMonth() + 1, dt.getDate())
  }
  const p = zoneParts(now, timeZone)
  return ymd(p.y, p.m, p.d)
}

// ---- times -----------------------------------------------------------------

export function toMinutes(t: LocalTime): number {
  return +t.slice(0, 2) * 60 + +t.slice(3, 5)
}

export function fromMinutes(min: number): LocalTime {
  const m = Math.max(0, Math.min(24 * 60 - 1, Math.round(min)))
  return `${pad2(Math.floor(m / 60))}:${pad2(m % 60)}`
}

export function isLocalTime(s: unknown): s is LocalTime {
  return typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s)
}

export function isLocalDate(s: unknown): s is LocalDate {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false
  return fromDay(toDay(s)) === s
}

// ---- time zones ------------------------------------------------------------

const fmtCache = new Map<string, Intl.DateTimeFormat>()

function zoneParts(epochMs: number, timeZone: string) {
  let f = fmtCache.get(timeZone)
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    })
    fmtCache.set(timeZone, f)
  }
  const o: Record<string, number> = {}
  for (const p of f.formatToParts(epochMs)) if (p.type !== 'literal') o[p.type] = +p.value
  return { y: o.year!, m: o.month!, d: o.day!, h: o.hour! % 24, min: o.minute!, s: o.second! }
}

/** Offset of `timeZone` from UTC at `epochMs`, in ms (Lisbon summer → +3_600_000). */
function zoneOffset(epochMs: number, timeZone: string): number {
  const p = zoneParts(epochMs, timeZone)
  const asUtc = Date.UTC(p.y, p.m - 1, p.d, p.h, p.min, p.s)
  return asUtc - Math.floor(epochMs / 1000) * 1000
}

/**
 * Epoch ms of a wall-clock date + time in `timeZone`.
 * A time repeated by a DST change resolves to the first instant; a time skipped by
 * a DST jump is shifted forward by the jump (01:30 in a 01:00→02:00 gap → 02:30).
 */
export function zonedToEpoch(date: LocalDate, time: LocalTime, timeZone: string): number {
  const [y, m, d] = parts(date)
  const wall = Date.UTC(y, m - 1, d, +time.slice(0, 2), +time.slice(3, 5))
  const before = zoneOffset(wall - 43_200_000, timeZone)
  const after = zoneOffset(wall + 43_200_000, timeZone)
  const valid = [wall - before, wall - after]
    .filter((t) => zoneOffset(t, timeZone) === wall - t)
    .sort((a, b) => a - b)
  return valid[0] ?? wall - before
}
