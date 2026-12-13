import { dayView, indexOccurrences, instancesBetween, type AgendaItem, type AnyRecord, type Occurrence, type Reminder, type Repeat } from '@planner/shared'
import { describe, expect, it } from 'vitest'
import { deleteInstance, editInstance, scopeAllowed, toggleInstance, type OpsCtx } from '../src/domain/agenda-ops'

const repeat = (p: Partial<Repeat>): Repeat => ({ freq: 'daily', interval: 1, weekdays: [], monthMode: 'dayOfMonth', until: null, count: null, ...p })
const item = (p: Partial<AgendaItem>): AgendaItem => ({
  type: 'agenda', id: 's', updatedAt: 0, deviceId: 'd', deleted: false, date: '2026-12-07',
  start: '09:00', end: '09:30', title: 'standup', notes: '', done: false, completedOn: null,
  rollover: true, taskId: null, sortKey: 'a0', repeat: null, ...p,
})

/** A tiny in-memory world to apply drafts to. */
function world(records: AnyRecord[]) {
  const m = new Map(records.map((r) => [`${r.type}/${r.id}`, r]))
  let n = 0
  const ctx: OpsCtx = {
    occurrencesOf: (id) => [...m.values()].filter((r): r is Occurrence => r.type === 'occurrence' && !r.deleted && r.seriesId === id),
    remindersOf: (id) => [...m.values()].filter((r): r is Reminder => r.type === 'reminder' && !r.deleted && r.itemId === id),
    newId: () => `new${++n}`,
  }
  const apply = (drafts: unknown[]) => {
    for (const d of drafts as AnyRecord[]) m.set(`${d.type}/${d.id}`, { ...d, updatedAt: 1, deviceId: 'd' })
  }
  const items = () => [...m.values()].filter((r): r is AgendaItem => r.type === 'agenda')
  const occs = () => indexOccurrences([...m.values()].filter((r): r is Occurrence => r.type === 'occurrence'))
  const day = (d: string) => dayView(d, '2026-12-14', items(), occs())
  const range = (a: string, b: string) => instancesBetween(items(), occs(), a, b)
  return { ctx, apply, day, range, m }
}

const weekly = item({ repeat: repeat({ freq: 'weekly', weekdays: [1, 3] }) })

describe('scoped edits', () => {
  it('this event: writes an occurrence override', () => {
    const w = world([weekly])
    const inst = w.day('2026-12-14').timed[0]!
    w.apply(editInstance(w.ctx, inst, { start: '10:00', end: '10:30', title: 'late' }, 'this'))
    expect(w.day('2026-12-14').timed.map((i) => [i.start, i.title])).toEqual([['10:00', 'late']])
    expect(w.day('2026-12-16').timed.map((i) => [i.start, i.title])).toEqual([['09:00', 'standup']])
    // moving it back to the series values clears the override fields
    w.apply(editInstance(w.ctx, w.day('2026-12-14').timed[0]!, { start: '09:00', end: '09:30' }, 'this'))
    expect(w.m.get('occurrence/s:2026-12-14')).toMatchObject({ start: null, end: null, title: 'late' })
  })

  it('this event: move to another day', () => {
    const w = world([weekly])
    w.apply(editInstance(w.ctx, w.day('2026-12-14').timed[0]!, { date: '2026-12-15' }, 'this'))
    expect(w.day('2026-12-14').timed).toEqual([])
    expect(w.day('2026-12-15').timed.map((i) => i.originalDate)).toEqual(['2026-12-14'])
  })

  it('all events: changes the series, shifting weekdays when moved', () => {
    const w = world([weekly])
    w.apply(editInstance(w.ctx, w.day('2026-12-14').timed[0]!, { date: '2026-12-15', start: '11:00', end: '11:30' }, 'all'))
    expect(w.range('2026-12-14', '2026-12-20').map((i) => [i.date, i.start])).toEqual([
      ['2026-12-15', '11:00'],
      ['2026-12-17', '11:00'],
    ])
  })

  it('this and following: splits the series and moves later overrides', () => {
    const w = world([weekly])
    w.apply(editInstance(w.ctx, w.day('2026-12-21').timed[0]!, { title: 'cancelled later' }, 'this'))
    w.apply(editInstance(w.ctx, w.day('2026-12-16').timed[0]!, { start: '08:00', end: '08:30' }, 'following'))
    const r = w.range('2026-12-07', '2026-12-23').map((i) => [i.date, i.start, i.title])
    expect(r).toEqual([
      ['2026-12-07', '09:00', 'standup'],
      ['2026-12-09', '09:00', 'standup'],
      ['2026-12-14', '09:00', 'standup'],
      ['2026-12-16', '08:00', 'standup'],
      ['2026-12-21', '08:00', 'cancelled later'],
      ['2026-12-23', '08:00', 'standup'],
    ])
  })

  it('following keeps a count total', () => {
    const w = world([item({ date: '2026-12-14', repeat: repeat({ count: 5 }) })])
    w.apply(editInstance(w.ctx, w.day('2026-12-16').timed[0]!, { title: 'x' }, 'following'))
    expect(w.range('2026-12-01', '2027-01-31').map((i) => i.title)).toEqual(['standup', 'standup', 'x', 'x', 'x'])
  })

  it('copies reminders to the new series', () => {
    const rem: Reminder = { type: 'reminder', id: 'r', updatedAt: 0, deviceId: 'd', deleted: false, itemId: 's', offsetMinutes: 5, atTime: null, devices: ['web'] }
    const w = world([weekly, rem])
    w.apply(editInstance(w.ctx, w.day('2026-12-16').timed[0]!, { title: 'x' }, 'following'))
    expect(w.ctx.remindersOf('new1')).toHaveLength(1)
  })

  it('timed ↔ day task is not allowed for one occurrence', () => {
    const w = world([weekly])
    const inst = w.day('2026-12-14').timed[0]!
    expect(scopeAllowed(inst, { start: null, end: null }, 'this')).toBe(false)
    expect(scopeAllowed(inst, { start: null, end: null }, 'all')).toBe(true)
    expect(scopeAllowed(inst, { start: '10:00', end: '11:00' }, 'this')).toBe(true)
  })
})

describe('scoped deletes and toggles', () => {
  it('this / following / all', () => {
    let w = world([weekly])
    w.apply(deleteInstance(w.ctx, w.day('2026-12-14').timed[0]!, 'this'))
    expect(w.range('2026-12-14', '2026-12-16').map((i) => i.date)).toEqual(['2026-12-16'])

    w = world([weekly])
    w.apply(deleteInstance(w.ctx, w.day('2026-12-14').timed[0]!, 'following'))
    expect(w.range('2026-12-01', '2026-12-31').map((i) => i.date)).toEqual(['2026-12-07', '2026-12-09'])

    w = world([weekly])
    w.apply(deleteInstance(w.ctx, w.day('2026-12-14').timed[0]!, 'all'))
    expect(w.range('2026-12-01', '2026-12-31')).toEqual([])
  })

  it('toggles single items and occurrences', () => {
    const w = world([weekly, item({ id: 'one', start: null, end: null, repeat: null, date: '2026-12-14' })])
    w.apply(toggleInstance(w.ctx, w.day('2026-12-14').dayTasks[0]!, '2026-12-14'))
    expect(w.m.get('agenda/one')).toMatchObject({ done: true, completedOn: '2026-12-14' })
    w.apply(toggleInstance(w.ctx, w.day('2026-12-14').timed[0]!, '2026-12-14'))
    expect(w.day('2026-12-14').timed[0]!.done).toBe(true)
    expect(w.day('2026-12-16').timed[0]!.done).toBe(false)
  })
})
