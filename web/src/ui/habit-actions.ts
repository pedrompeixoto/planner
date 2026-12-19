import { habitLogId, type LocalDate } from '@planner/shared'
import { store } from '../core/app'
import { today } from '../core/clock'
import { flash } from './state'

/** Logs or un-logs a habit on a day (Habits grid, Today check-ins). */
export function toggleHabitLog(habitId: string, date: LocalDate) {
  if (date > today()) return flash("Can't log the future")
  const id = habitLogId(habitId, date)
  const existing = store.peek('habitLog', id)
  store.commit(
    [existing ? { ...existing, deleted: !existing.deleted } : { type: 'habitLog', id, deleted: false, habitId, date, note: '' }],
    'log',
  )
}
