// Turns agenda items + occurrence overrides into concrete instances for a date range,
// and builds the day view (spec/data-model.md "What shows on day D").

import { addDays } from './dates'
import { expand, periodDays } from './recurrence'
import { occurrenceId, type AgendaItem, type LocalDate, type LocalTime, type Occurrence } from './types'

export interface Instance {
  /** item id for a single item, occurrence id for a series occurrence */
  key: string
  item: AgendaItem
  /** set for occurrences of a series */
  originalDate: LocalDate | null
  occurrence: Occurrence | null
  date: LocalDate
  start: LocalTime | null
  end: LocalTime | null
  title: string
  notes: string
  done: boolean
  completedOn: LocalDate | null
  cancelled: boolean
}

export type OccurrenceIndex = ReadonlyMap<string, readonly Occurrence[]>

/** Groups live occurrence records by series id. */
export function indexOccurrences(occs: Iterable<Occurrence>): Map<string, Occurrence[]> {
  const m = new Map<string, Occurrence[]>()
  for (const o of occs) {
    if (o.deleted) continue
    let list = m.get(o.seriesId)
    if (!list) m.set(o.seriesId, (list = []))
    list.push(o)
  }
  return m
}

export function singleInstance(item: AgendaItem): Instance {
  return {
    key: item.id,
    item,
    originalDate: null,
    occurrence: null,
    date: item.date,
    start: item.start,
    end: item.end,
    title: item.title,
    notes: item.notes,
    done: item.done,
    completedOn: item.completedOn,
    cancelled: false,
  }
}

export function occurrenceInstance(series: AgendaItem, originalDate: LocalDate, o: Occurrence | null): Instance {
  const live = o && !o.deleted ? o : null
  const timed = live && live.start !== null ? live.start : series.start
  return {
    key: occurrenceId(series.id, originalDate),
    item: series,
    originalDate,
    occurrence: live,
    date: live?.date ?? originalDate,
    start: timed,
    end: live && live.start !== null ? live.end : series.end,
    title: live?.title ?? series.title,
    notes: live?.notes ?? series.notes,
    done: live?.done ?? false,
    completedOn: live?.completedOn ?? null,
    cancelled: live?.cancelled ?? false,
  }
}

/**
 * Instances of one series whose (possibly moved) date is within [from, to].
 * Cancelled occurrences are included with `cancelled = true`; callers usually filter them.
 */
export function seriesInstances(
  series: AgendaItem,
  occs: readonly Occurrence[] | undefined,
  from: LocalDate,
  to: LocalDate,
): Instance[] {
  if (!series.repeat || series.deleted) return []
  const byDate = new Map<LocalDate, Occurrence>()
  for (const o of occs ?? []) if (!o.deleted) byDate.set(o.originalDate, o)
  const out: Instance[] = []
  for (const d of expand(series.date, series.repeat, from, to)) {
    const inst = occurrenceInstance(series, d, byDate.get(d) ?? null)
    if (inst.date >= from && inst.date <= to) out.push(inst)
  }
  // occurrences moved into the range from outside it
  for (const o of byDate.values()) {
    if (o.date === null || o.date < from || o.date > to) continue
    if (o.originalDate >= from && o.originalDate <= to) continue
    if (expand(series.date, series.repeat, o.originalDate, o.originalDate).length === 0) continue
    out.push(occurrenceInstance(series, o.originalDate, o))
  }
  return out
}

/** All live instances (single + recurring, not cancelled) within [from, to]. */
export function instancesBetween(
  items: Iterable<AgendaItem>,
  occs: OccurrenceIndex,
  from: LocalDate,
  to: LocalDate,
): Instance[] {
  const out: Instance[] = []
  for (const item of items) {
    if (item.deleted) continue
    if (item.repeat) {
      for (const i of seriesInstances(item, occs.get(item.id), from, to)) if (!i.cancelled) out.push(i)
    } else if (item.date >= from && item.date <= to) {
      out.push(singleInstance(item))
    }
  }
  return out
}

/**
 * The most recent occurrence of a series before `today` (after moves), if it was
 * missed (not done, not cancelled). Older misses count as skipped.
 */
export function lastMissed(series: AgendaItem, occs: readonly Occurrence[] | undefined, today: LocalDate): Instance | null {
  if (!series.repeat || series.deleted || series.date >= today) return null
  const look = periodDays(series.repeat) * 2 + 2
  const past = seriesInstances(series, occs, addDays(today, -look), addDays(today, -1)).filter((i) => !i.cancelled)
  if (past.length === 0) return null
  let latest = past[0]!
  for (const i of past) if (i.date > latest.date || (i.date === latest.date && i.originalDate! > latest.originalDate!)) latest = i
  return latest.done ? null : latest
}

export interface DayView {
  /** timed entries, sorted by start */
  timed: Instance[]
  /** untimed day tasks planned for D, plus done carried tasks completed on D */
  dayTasks: Instance[]
  /** only on today: unfinished rollover day tasks from earlier days */
  carried: Instance[]
  /** only on today: unfinished non-rollover day tasks from earlier days */
  overdue: Instance[]
}

const byStart = (a: Instance, b: Instance) =>
  (a.start ?? '') < (b.start ?? '') ? -1 : (a.start ?? '') > (b.start ?? '') ? 1 : a.title < b.title ? -1 : 1
const bySort = (a: Instance, b: Instance) =>
  a.item.sortKey < b.item.sortKey ? -1 : a.item.sortKey > b.item.sortKey ? 1 : a.key < b.key ? -1 : 1
const byDateThenSort = (a: Instance, b: Instance) => (a.date !== b.date ? (a.date < b.date ? -1 : 1) : bySort(a, b))

/**
 * Builds the view for day `d`. `items` should be all agenda items (the caller
 * may pre-filter to those that can matter, but series and past day tasks are needed).
 */
export function dayView(
  d: LocalDate,
  today: LocalDate,
  items: Iterable<AgendaItem>,
  occs: OccurrenceIndex,
): DayView {
  const timed: Instance[] = []
  const dayTasks: Instance[] = []
  const carried: Instance[] = []
  const overdue: Instance[] = []
  const isToday = d === today
  const seen = new Set<string>()

  for (const item of items) {
    if (item.deleted) continue
    if (!item.repeat) {
      const inst = singleInstance(item)
      if (item.start !== null) {
        if (item.date === d) timed.push(inst)
        continue
      }
      if (item.date === d || (item.done && item.completedOn === d)) {
        dayTasks.push(inst)
      } else if (isToday && !item.done && item.date < today) {
        ;(item.rollover ? carried : overdue).push(inst)
      }
      continue
    }

    const own = occs.get(item.id)
    let hasToday = false
    for (const inst of seriesInstances(item, own, d, d)) {
      if (inst.cancelled) continue
      seen.add(inst.key)
      hasToday = true
      ;(inst.start !== null ? timed : dayTasks).push(inst)
    }
    if (item.start !== null) continue
    // a recurring day task completed on D after being carried over
    for (const o of own ?? []) {
      if (!o.done || o.completedOn !== d || seen.has(o.id)) continue
      const inst = seriesInstances(item, own, o.date ?? o.originalDate, o.date ?? o.originalDate).find(
        (i) => i.key === o.id,
      )
      if (inst && inst.start === null && !inst.cancelled) {
        seen.add(inst.key)
        dayTasks.push(inst)
      }
    }
    // a series with an occurrence today stands in for its missed ones
    if (isToday && !hasToday) {
      const missed = lastMissed(item, own, today)
      if (missed && missed.start === null) (item.rollover ? carried : overdue).push(missed)
    }
  }

  timed.sort(byStart)
  dayTasks.sort(bySort)
  carried.sort(byDateThenSort)
  overdue.sort(byDateThenSort)
  return { timed, dayTasks, carried, overdue }
}
