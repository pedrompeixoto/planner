// The Today screen's content: what's on now, what's next, the day's tasks in one list, the rest of
// the day. Pure, shared by web and Android (android/.../core/Today.kt) so both show the same thing.

import type { DayView, Instance } from './agenda'
import { toMinutes } from './dates'

export type TodaySection = 'overdue' | 'carried' | 'tasks'
export interface TodayTask {
  inst: Instance
  section: TodaySection
}

export interface TodayModel {
  /** timed entries running at `nowMinute` (overlaps give several), not done */
  now: Instance[]
  /** the first entry starting after `nowMinute`, not done */
  next: Instance | null
  /** open tasks: overdue, then carried over, then today's, each in their usual order */
  tasks: TodayTask[]
  /** today's ticked tasks, collapsed under "N done" */
  doneTasks: TodayTask[]
  /** timed entries that haven't ended, minus the ones in `now` / `next` */
  later: Instance[]
  /** timed entries that have ended */
  earlier: Instance[]
}

/** An entry without an end lasts an hour (as drawn on the grid). */
export const DEFAULT_ENTRY_MINUTES = 60

export function entrySpan(i: Instance): [number, number] {
  const s = toMinutes(i.start!)
  return [s, i.end ? toMinutes(i.end) : s + DEFAULT_ENTRY_MINUTES]
}

export function todayModel(v: DayView, nowMinute: number): TodayModel {
  const timed = v.timed.filter((i) => !i.cancelled && i.start)
  const now = timed.filter((i) => {
    const [s, e] = entrySpan(i)
    return !i.done && s <= nowMinute && nowMinute < e
  })
  const next = timed.find((i) => !i.done && entrySpan(i)[0] > nowMinute) ?? null
  const shown = new Set([...now.map((i) => i.key), next?.key])
  const later = timed.filter((i) => entrySpan(i)[1] > nowMinute && !shown.has(i.key))
  const earlier = timed.filter((i) => entrySpan(i)[1] <= nowMinute && !shown.has(i.key))
  const all: TodayTask[] = [
    ...v.overdue.map((inst) => ({ inst, section: 'overdue' as const })),
    ...v.carried.map((inst) => ({ inst, section: 'carried' as const })),
    ...v.dayTasks.map((inst) => ({ inst, section: 'tasks' as const })),
  ].filter((t) => !t.inst.cancelled)
  return {
    now,
    next,
    tasks: all.filter((t) => !t.inst.done),
    doneTasks: all.filter((t) => t.inst.done),
    later,
    earlier,
  }
}

/** "in 5 min", "in 1 h 20 min", "in 2 h" — minutes until `target` (positive). */
export function minutesLabel(min: number): string {
  if (min < 60) return `${Math.max(1, min)} min`
  const h = Math.floor(min / 60)
  const m = min % 60
  return m ? `${h} h ${m} min` : `${h} h`
}
