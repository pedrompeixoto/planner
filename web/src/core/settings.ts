// Synced settings (spec/data-model.md "Setting") with defaults.

import type { ReminderDevice } from '@planner/shared'
import { store } from './app'

export interface Settings {
  rolloverDefault: boolean
  defaultReminderDevices: ReminderDevice[]
  dayStartHour: number
  dayEndHour: number
  timeZone: string
  /** ask before every delete (y/n on the web, a dialog on Android) */
  confirmDelete: boolean
  /** weekday the meal plan fills itself: 1 = Mon … 7 = Sun, 0 = only by hand */
  mealPlanDay: number
  /** date of the last weekly run; null until the first plan is made by hand */
  mealPlanLast: string | null
}

const localZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'

export const DEFAULTS: Settings = {
  rolloverDefault: true,
  defaultReminderDevices: ['android', 'web'],
  dayStartHour: 6,
  dayEndHour: 23,
  timeZone: localZone(),
  confirmDelete: true,
  mealPlanDay: 5,
  mealPlanLast: null,
}

/** Tracked read. */
export function setting<K extends keyof Settings>(key: K): Settings[K] {
  const r = store.get('setting', key)
  return r && !r.deleted ? (r.value as Settings[K]) : DEFAULTS[key]
}

export function setSetting<K extends keyof Settings>(key: K, value: Settings[K], undoable = true) {
  const draft = { type: 'setting' as const, id: key, deleted: false, value }
  if (undoable) store.commit([draft], `set ${key}`)
  else store.writeLocal([draft])
}

/** Writes this device's time zone if no device has yet (the worker needs it for push). */
export function ensureTimeZone() {
  const r = store.peek('setting', 'timeZone')
  if (!r || r.deleted) setSetting('timeZone', localZone(), false)
}
