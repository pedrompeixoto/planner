// Fire times are computed from the item, never stored (spec/data-model.md "Reminder").

import { seriesInstances, singleInstance, type Instance } from './agenda'
import { addDays, toMinutes, zonedToEpoch } from './dates'
import type { AgendaItem, LocalDate, Occurrence, Reminder } from './types'

export interface FireTime {
  reminderId: string
  fireAt: number
  instance: Instance
}

/** Wall-clock minutes from the instance's midnight at which the reminder fires (may be negative). */
export function fireMinute(reminder: Reminder, inst: Instance): number | null {
  if (reminder.offsetMinutes != null && inst.start !== null) return toMinutes(inst.start) - reminder.offsetMinutes
  if (reminder.atTime) return toMinutes(reminder.atTime)
  return null
}

/**
 * Fire times of one reminder within (fromMs, toMs], converting local times with `timeZone`.
 * `fromDate`/`toDate` bound the local dates to look at (pad by a day on each side).
 */
export function fireTimes(
  reminder: Reminder,
  item: AgendaItem | undefined,
  occs: readonly Occurrence[] | undefined,
  fromDate: LocalDate,
  toDate: LocalDate,
  fromMs: number,
  toMs: number,
  timeZone: string,
): FireTime[] {
  if (reminder.deleted || !item || item.deleted) return []
  const padDays = Math.ceil(Math.max(0, reminder.offsetMinutes ?? 0) / 1440)
  const from = addDays(fromDate, -1)
  const to = addDays(toDate, 1 + padDays)
  const insts = item.repeat
    ? seriesInstances(item, occs, from, to)
    : item.date >= from && item.date <= to
      ? [singleInstance(item)]
      : []
  const out: FireTime[] = []
  for (const inst of insts) {
    if (inst.done || inst.cancelled) continue
    const minute = fireMinute(reminder, inst)
    if (minute == null) continue
    const dayShift = Math.floor(minute / 1440)
    const m = minute - dayShift * 1440
    const time = `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
    const fireAt = zonedToEpoch(addDays(inst.date, dayShift), time, timeZone)
    if (fireAt > fromMs && fireAt <= toMs) out.push({ reminderId: reminder.id, fireAt, instance: inst })
  }
  return out.sort((a, b) => a.fireAt - b.fireAt)
}
