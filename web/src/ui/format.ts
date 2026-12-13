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

export const dots = (n: number, target: number) => {
  const filled = Math.min(n, target)
  return '●'.repeat(filled) + '○'.repeat(Math.max(0, target - filled))
}
