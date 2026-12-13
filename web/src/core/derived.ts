// Shared memos over the store. Created once inside the app's reactive root.

import {
  indexOccurrences,
  logDates,
  type AgendaItem,
  type Habit,
  type HabitLog,
  type LocalDate,
  type Occurrence,
  type Reminder,
  type Task,
} from '@planner/shared'
import { createMemo, createRoot } from 'solid-js'
import type { OpsCtx } from '../domain/agenda-ops'
import { uuidv7 } from '@planner/shared'
import { store } from './app'

function build() {
  const tasks = createMemo<Task[]>(() => store.live('task'))
  const agenda = createMemo<AgendaItem[]>(() => store.live('agenda'))
  const occurrences = createMemo(() => indexOccurrences(store.map('occurrence').values()))
  const reminders = createMemo(() => {
    const m = new Map<string, Reminder[]>()
    for (const r of store.live('reminder')) {
      let l = m.get(r.itemId)
      if (!l) m.set(r.itemId, (l = []))
      l.push(r)
    }
    return m
  })
  const habits = createMemo<Habit[]>(() =>
    store
      .live('habit')
      .filter((h) => !h.archived)
      .sort((a, b) => (a.sortKey < b.sortKey ? -1 : a.sortKey > b.sortKey ? 1 : a.id < b.id ? -1 : 1)),
  )
  const habitDates = createMemo(() => {
    const by = new Map<string, HabitLog[]>()
    for (const l of store.map('habitLog').values()) {
      let x = by.get(l.habitId)
      if (!x) by.set(l.habitId, (x = []))
      x.push(l)
    }
    const out = new Map<string, Set<LocalDate>>()
    for (const [id, logs] of by) out.set(id, logDates(logs))
    return out
  })
  return { tasks, agenda, occurrences, reminders, habits, habitDates }
}

export let data: ReturnType<typeof build>

export function initDerived() {
  createRoot(() => {
    data = build()
  })
}

/** Context for agenda-ops, reading current (untracked-safe) data. */
export const opsCtx: OpsCtx = {
  occurrencesOf: (id: string): Occurrence[] =>
    [...store.map('occurrence').values()].filter((o) => !o.deleted && o.seriesId === id),
  remindersOf: (id: string): Reminder[] => data.reminders().get(id) ?? [],
  newId: () => uuidv7(),
}
