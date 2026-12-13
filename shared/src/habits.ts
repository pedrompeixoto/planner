// Habit progress and streaks (spec/data-model.md "Habit").

import { addDays, addMonths, startOfMonth, startOfWeek } from './dates'
import type { Habit, HabitLog, LocalDate } from './types'

export function periodStart(period: Habit['period'], d: LocalDate): LocalDate {
  return period === 'week' ? startOfWeek(d) : startOfMonth(d)
}

export function nextPeriod(period: Habit['period'], start: LocalDate): LocalDate {
  return period === 'week' ? addDays(start, 7) : addMonths(start, 1)
}

export function prevPeriod(period: Habit['period'], start: LocalDate): LocalDate {
  return period === 'week' ? addDays(start, -7) : addMonths(start, -1)
}

/** Live log dates of one habit, as a set. */
export function logDates(logs: Iterable<HabitLog>): Set<LocalDate> {
  const s = new Set<LocalDate>()
  for (const l of logs) if (!l.deleted) s.add(l.date)
  return s
}

export function countInPeriod(period: Habit['period'], dates: ReadonlySet<LocalDate>, d: LocalDate): number {
  const from = periodStart(period, d)
  const to = nextPeriod(period, from)
  let n = 0
  for (const x of dates) if (x >= from && x < to) n++
  return n
}

/**
 * Consecutive periods where the target was met, ending with the last finished period.
 * The current period adds one if its target is already met; an unfinished current
 * period doesn't break the streak.
 */
export function streak(habit: Habit, dates: ReadonlySet<LocalDate>, today: LocalDate): number {
  const counts = new Map<LocalDate, number>()
  let earliest: LocalDate | null = null
  for (const x of dates) {
    const p = periodStart(habit.period, x)
    counts.set(p, (counts.get(p) ?? 0) + 1)
    if (earliest === null || p < earliest) earliest = p
  }
  if (earliest === null) return 0
  const current = periodStart(habit.period, today)
  let n = (counts.get(current) ?? 0) >= habit.target ? 1 : 0
  for (let p = prevPeriod(habit.period, current); p >= earliest; p = prevPeriod(habit.period, p)) {
    if ((counts.get(p) ?? 0) >= habit.target) n++
    else break
  }
  return n
}
