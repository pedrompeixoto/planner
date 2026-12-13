import type { AgendaItem, Occurrence, Repeat } from '../src/types'

let n = 0
export function item(p: Partial<AgendaItem>): AgendaItem {
  n++
  return {
    type: 'agenda',
    id: p.id ?? `item${n}`,
    updatedAt: 1,
    deviceId: 'd',
    deleted: false,
    date: '2026-12-14',
    start: null,
    end: null,
    title: p.title ?? `Item ${n}`,
    notes: '',
    done: false,
    completedOn: null,
    rollover: true,
    taskId: null,
    sortKey: 'a0',
    repeat: null,
    ...p,
  }
}

export function occ(series: AgendaItem, originalDate: string, p: Partial<Occurrence>): Occurrence {
  return {
    type: 'occurrence',
    id: `${series.id}:${originalDate}`,
    updatedAt: 1,
    deviceId: 'd',
    deleted: false,
    seriesId: series.id,
    originalDate,
    cancelled: false,
    done: false,
    completedOn: null,
    date: null,
    start: null,
    end: null,
    title: null,
    notes: null,
    ...p,
  }
}

export const repeat = (p: Partial<Repeat>): Repeat => ({
  freq: 'daily',
  interval: 1,
  weekdays: [],
  monthMode: 'dayOfMonth',
  until: null,
  count: null,
  ...p,
})
