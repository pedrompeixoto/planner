// Quick-add and repeat syntax (spec/keymap-web.md).

import {
  fromMinutes,
  isLocalDate,
  toMinutes,
  weekday,
  type LocalDate,
  type LocalTime,
  type Repeat,
} from '@planner/shared'

const DAYS: Record<string, number> = {
  mo: 1, mon: 1, monday: 1,
  tu: 2, tue: 2, tues: 2, tuesday: 2,
  we: 3, wed: 3, wednesday: 3,
  th: 4, thu: 4, thur: 4, thurs: 4, thursday: 4,
  fr: 5, fri: 5, friday: 5,
  sa: 6, sat: 6, saturday: 6,
  su: 7, sun: 7, sunday: 7,
}
const DAY_NAMES = ['', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']

/** '9', '9:30', '09:30', '14' → 'HH:MM' (hours alone only when allowBare). */
export function parseTime(s: string, allowBare = true): LocalTime | null {
  const m = /^(\d{1,2})(?::(\d{2}))?$/.exec(s.trim())
  if (!m || (!allowBare && m[2] === undefined)) return null
  const h = +m[1]!
  const min = m[2] === undefined ? 0 : +m[2]
  if (h > 23 || min > 59) return null
  return fromMinutes(h * 60 + min)
}

/** '14:00', '14-15:30', '9:30-10' → [start, end]. */
export function parseTimeRange(s: string, allowBare = false): [LocalTime, LocalTime] | null {
  const parts = s.split('-')
  if (parts.length === 1) {
    const st = parseTime(parts[0]!, allowBare)
    if (!st) return null
    return [st, fromMinutes(Math.min(toMinutes(st) + 60, 23 * 60 + 59))]
  }
  if (parts.length !== 2) return null
  const st = parseTime(parts[0]!, true)
  const en = parseTime(parts[1]!, true)
  if (!st || !en || toMinutes(en) <= toMinutes(st)) return null
  // a range like "14-15" is a time even without colons
  return [st, en]
}

function parseDays(s: string): number[] | null {
  const out: number[] = []
  for (const p of s.toLowerCase().split(',')) {
    if (!p) continue
    const d = DAYS[p]
    if (!d) return null
    out.push(d)
  }
  return out.length ? [...new Set(out)].sort((a, b) => a - b) : null
}

const rep = (p: Partial<Repeat> & Pick<Repeat, 'freq'>): Repeat => ({
  interval: 1,
  weekdays: [],
  monthMode: 'dayOfMonth',
  until: null,
  count: null,
  ...p,
})

/**
 * Repeat spec: 'daily', 'weekdays', 'weekly', 'mon,wed', '2w thu', '3d', 'monthly',
 * 'monthly nth' (e.g. "2nd Monday" / "last Friday", from the start date), 'yearly';
 * optionally followed by 'until 2027-06-30' or 'x10'. Returns null if not understood.
 */
export function parseRepeat(text: string, start: LocalDate): Repeat | null {
  const words = text.trim().toLowerCase().replace(/-nth\b/, ' nth').split(/\s+/).filter(Boolean)
  if (!words.length) return null
  let until: string | null = null
  let count: number | null = null
  for (let i = words.length - 1; i > 0; i--) {
    const w = words[i]!
    if (/^x\d+$/.test(w) && count === null) {
      count = +w.slice(1)
      words.splice(i, 1)
    } else if (words[i - 1] === 'until' && isLocalDate(w) && until === null) {
      until = w
      words.splice(i - 1, 2)
      i--
    }
  }
  const [head, ...rest] = words
  if (!head) return null
  const restDays = rest.length ? parseDays(rest.join(',')) : null
  let r: Repeat | null = null
  const n = /^(\d+)([dwmy])$/.exec(head)
  if (head === 'daily' || head === 'day') r = rep({ freq: 'daily' })
  else if (head === 'weekdays') r = rep({ freq: 'weekly', weekdays: [1, 2, 3, 4, 5] })
  else if (head === 'weekends') r = rep({ freq: 'weekly', weekdays: [6, 7] })
  else if (head === 'weekly' || head === 'week') r = rep({ freq: 'weekly', weekdays: restDays ?? [weekday(start)] })
  else if (head === 'monthly' || head === 'month')
    r = rep({ freq: 'monthly', monthMode: rest[0] === 'nth' ? 'nthWeekday' : 'dayOfMonth' })
  else if (head === 'yearly' || head === 'year') r = rep({ freq: 'yearly' })
  else if (n) {
    const interval = Math.max(1, +n[1]!)
    const freq = ({ d: 'daily', w: 'weekly', m: 'monthly', y: 'yearly' } as const)[n[2] as 'd' | 'w' | 'm' | 'y']
    r = rep({
      freq,
      interval,
      weekdays: freq === 'weekly' ? (restDays ?? [weekday(start)]) : [],
      monthMode: freq === 'monthly' && rest[0] === 'nth' ? 'nthWeekday' : 'dayOfMonth',
    })
  } else {
    const days = parseDays([head, ...rest].join(','))
    if (days) r = rep({ freq: 'weekly', weekdays: days })
  }
  if (!r) return null
  return { ...r, until, count: until ? null : count }
}

/** Human text for a repeat, the inverse of parseRepeat. */
export function formatRepeat(r: Repeat): string {
  let s: string
  const every = r.interval > 1
  switch (r.freq) {
    case 'daily':
      s = every ? `${r.interval}d` : 'daily'
      break
    case 'weekly': {
      const days = r.weekdays.map((d) => DAY_NAMES[d]).join(',')
      if (!every && r.weekdays.join() === '1,2,3,4,5') s = 'weekdays'
      else s = every ? `${r.interval}w ${days}` : days
      break
    }
    case 'monthly':
      s = (every ? `${r.interval}m` : 'monthly') + (r.monthMode === 'nthWeekday' ? ' nth' : '')
      break
    case 'yearly':
      s = every ? `${r.interval}y` : 'yearly'
  }
  if (r.until) s += ` until ${r.until}`
  else if (r.count) s += ` x${r.count}`
  return s
}

export type ReminderSpec = { offsetMinutes: number; atTime: null } | { offsetMinutes: null; atTime: LocalTime }

/** '-15' → 15 min before; '0' → at start; '9:30' → at 9:30. */
export function parseReminder(s: string): ReminderSpec | null {
  const t = s.trim()
  if (/^-\d+$/.test(t)) return { offsetMinutes: +t.slice(1), atTime: null }
  if (t === '0') return { offsetMinutes: 0, atTime: null }
  const at = parseTime(t, true)
  return at ? { offsetMinutes: null, atTime: at } : null
}

export function formatReminder(r: { offsetMinutes: number | null; atTime: string | null }): string {
  if (r.offsetMinutes != null) return r.offsetMinutes === 0 ? '0' : `-${r.offsetMinutes}`
  return r.atTime ?? ''
}

export interface QuickAdd {
  title: string
  start: LocalTime | null
  end: LocalTime | null
  rollover: boolean | null
  reminder: ReminderSpec | null
  repeat: Repeat | null
}

/**
 * '14-15:30 Dentist !r @-15 *mon,wed' → parts. Unknown markers stay in the title.
 */
export function parseQuickAdd(input: string, date: LocalDate): QuickAdd {
  let words = input.trim().split(/\s+/).filter(Boolean)
  let start: LocalTime | null = null
  let end: LocalTime | null = null
  if (words.length > 1 || (words.length === 1 && /[:-]/.test(words[0]!))) {
    const range = parseTimeRange(words[0]!, false)
    if (range && (words[0]!.includes(':') || words[0]!.includes('-'))) {
      ;[start, end] = range
      words = words.slice(1)
    }
  }
  let rollover: boolean | null = null
  let reminder: ReminderSpec | null = null
  let repeat: Repeat | null = null
  const title: string[] = []
  for (let i = 0; i < words.length; i++) {
    const w = words[i]!
    if (w === '!r') rollover = true
    else if (w === '!nr') rollover = false
    else if (w.length > 1 && w[0] === '@' && parseReminder(w.slice(1))) reminder = parseReminder(w.slice(1))
    else if (w.length > 1 && w[0] === '*') {
      let spec = w.slice(1)
      // '*2w thu' and '*weekly mon' take the following day list
      const next = words[i + 1]
      if (next && /^(\d+w|weekly)$/.test(spec) && parseDays(next)) {
        spec += ' ' + next
        i++
      }
      const r = parseRepeat(spec, date)
      if (r) repeat = r
      else title.push(w)
    } else title.push(w)
  }
  return { title: title.join(' '), start, end, rollover, reminder, repeat }
}

// ---- live preview while typing ------------------------------------------------------

const DAY_LABELS = ['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const UNITS = { daily: ['day', 'days'], weekly: ['week', 'weeks'], monthly: ['month', 'months'], yearly: ['year', 'years'] } as const

const minutesText = (m: number) => (m % 60 === 0 && m >= 60 ? `${m / 60} h` : m > 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`)

/** A repeat in words: "every day", "weekdays", "Mon, Wed", "every 2 weeks on Thu", "monthly until 2027-06-30". */
export function describeRepeat(r: Repeat): string {
  let s: string
  const days = r.weekdays.map((d) => DAY_LABELS[d]).join(', ')
  if (r.freq === 'weekly' && r.interval === 1) {
    s = r.weekdays.join() === '1,2,3,4,5' ? 'weekdays' : r.weekdays.join() === '6,7' ? 'weekends' : `every ${days}`
  } else if (r.interval === 1) s = { daily: 'every day', monthly: 'monthly', yearly: 'yearly', weekly: '' }[r.freq]
  else s = `every ${r.interval} ${UNITS[r.freq][1]}` + (r.freq === 'weekly' && days ? ` on ${days}` : '')
  if (r.freq === 'monthly' && r.monthMode === 'nthWeekday') s += ' (same weekday)'
  if (r.until) s += ` until ${r.until}`
  else if (r.count) s += ` ×${r.count}`
  return s
}

/**
 * What the quick-add parser understood, in words, for the line above the field:
 * `parts` like "🕘 9:30–10:30", "🔔 10 min before", "↻ every Mon, Wed", "rolls over";
 * `problems` for words that look like a code but don't parse ("@-1x"), which stay in the title.
 * Both empty for a plain title.
 */
export function describeQuickAdd(input: string, date: LocalDate): { parts: string[]; problems: string[] } {
  const q = parseQuickAdd(input, date)
  const parts: string[] = []
  if (q.start) parts.push(`🕘 ${q.start}${q.end ? '–' + q.end : ''}`)
  if (q.reminder)
    parts.push(
      q.reminder.atTime
        ? `🔔 at ${q.reminder.atTime}`
        : q.reminder.offsetMinutes === 0
          ? '🔔 at start'
          : `🔔 ${minutesText(q.reminder.offsetMinutes!)} before`,
    )
  if (q.repeat) parts.push(`↻ ${describeRepeat(q.repeat)}`)
  if (q.rollover === true) parts.push('rolls over')
  if (q.rollover === false) parts.push("doesn't roll over")
  const problems = q.title
    .split(/\s+/)
    .filter((w) => w.length > 1 && (w[0] === '@' || w[0] === '*' || (w[0] === '!' && /^![a-z]+$/.test(w))))
    .map((w) => `can't read '${w}'`)
  return { parts, problems }
}
