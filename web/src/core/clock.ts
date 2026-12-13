// Time with the server clock offset, and a `today` signal that flips at local midnight.

import { today as localToday, type LocalDate } from '@planner/shared'
import { createSignal } from 'solid-js'

let offset = 0

export function setClockOffset(ms: number) {
  offset = Number.isFinite(ms) ? ms : 0
}

export const clockOffset = () => offset

/** Timestamp for `updatedAt`: client clock corrected by the server offset. */
export const now = () => Date.now() + offset

const [todaySig, setToday] = createSignal<LocalDate>(localToday())
export const today = todaySig

let timer: ReturnType<typeof setTimeout> | undefined

export function refreshToday() {
  setToday(localToday())
  clearTimeout(timer)
  const d = new Date()
  const next = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, 0, 0, 1).getTime()
  timer = setTimeout(refreshToday, Math.min(next - d.getTime(), 2 ** 31 - 1))
}

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') refreshToday()
  })
}
