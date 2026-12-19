import { parts, weekday, type LocalDate } from '@planner/shared'

const WD = ['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const MO = ['', 'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

export const weekdayName = (d: LocalDate) => WD[weekday(d)]!

export function formatLongDate(d: LocalDate) {
  const [y, m, day] = parts(d)
  return `${WD[weekday(d)]} ${day} ${MO[m]} ${y}`
}

export function formatShortDate(d: LocalDate) {
  const [, m, day] = parts(d)
  return `${WD[weekday(d)]} ${day} ${MO[m]}`
}

/** "14–20 Dec 2026", "28 Dec – 3 Jan 2027", "30 Nov – 6 Dec 2026" */
export function formatWeekRange(monday: LocalDate, sunday: LocalDate) {
  const [y1, m1, d1] = parts(monday)
  const [y2, m2, d2] = parts(sunday)
  if (y1 !== y2) return `${d1} ${MO[m1]} ${y1} – ${d2} ${MO[m2]} ${y2}`
  if (m1 !== m2) return `${d1} ${MO[m1]} – ${d2} ${MO[m2]} ${y2}`
  return `${d1}–${d2} ${MO[m2]} ${y2}`
}

export const dots = (n: number, target: number) => {
  const filled = Math.min(n, target)
  return '●'.repeat(filled) + '○'.repeat(Math.max(0, target - filled))
}

/** When a todo is scheduled in the agenda: "Today", "Tomorrow", "Tue 15", or "overdue". */
export function scheduledLabel(date: LocalDate, rollover: boolean, today: LocalDate, tomorrow: LocalDate): { text: string; overdue: boolean } {
  if (date < today) return rollover ? { text: 'Today', overdue: false } : { text: 'overdue', overdue: true }
  if (date === today) return { text: 'Today', overdue: false }
  if (date === tomorrow) return { text: 'Tomorrow', overdue: false }
  const [, , day] = parts(date)
  return { text: `${WD[weekday(date)]} ${day}`, overdue: false }
}
