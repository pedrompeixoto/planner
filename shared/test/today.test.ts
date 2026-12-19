import { describe, expect, it } from 'vitest'
import { dayView } from '../src/agenda'
import { minutesLabel, todayModel } from '../src/today'
import { item } from './fixtures'

const TODAY = '2026-12-14'
const titles = (xs: { title: string }[]) => xs.map((x) => x.title)
const m = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3))

// Same cases as android/.../core/TodayTest.kt
describe('todayModel', () => {
  const items = [
    item({ title: 'standup', start: '09:30', end: '09:45' }),
    item({ title: 'review', start: '11:00', end: '12:00' }),
    item({ title: 'lunch', start: '13:00', end: '14:00' }),
    item({ title: 'no end', start: '18:00' }),
    item({ title: 'send invoice', sortKey: 'a1' }),
    item({ title: 'dry cleaning', sortKey: 'a2', done: true, completedOn: TODAY }),
    item({ title: 'plants', date: '2026-12-12', rollover: true }),
    item({ title: 'call bank', date: '2026-12-11', rollover: false }),
  ]
  const v = dayView(TODAY, TODAY, items, new Map())

  it('running entry is now, the following one is next, the rest is later', () => {
    const t = todayModel(v, m('09:38'))
    expect(titles(t.now)).toEqual(['standup'])
    expect(t.next?.title).toBe('review')
    expect(titles(t.later)).toEqual(['lunch', 'no end'])
    expect(t.earlier).toEqual([])
  })

  it('between entries: no now, next only; ended ones are earlier', () => {
    const t = todayModel(v, m('10:00'))
    expect(t.now).toEqual([])
    expect(t.next?.title).toBe('review')
    expect(titles(t.earlier)).toEqual(['standup'])
    expect(titles(t.later)).toEqual(['lunch', 'no end'])
  })

  it('back to back: the end minute belongs to the next entry', () => {
    const b2b = dayView(TODAY, TODAY, [item({ title: 'a', start: '10:00', end: '11:00' }), item({ title: 'b', start: '11:00', end: '12:00' })], new Map())
    const t = todayModel(b2b, m('11:00'))
    expect(titles(t.now)).toEqual(['b'])
    expect(t.next).toBeNull()
    expect(titles(t.earlier)).toEqual(['a'])
  })

  it('an entry without an end lasts an hour', () => {
    expect(titles(todayModel(v, m('18:59')).now)).toEqual(['no end'])
    expect(todayModel(v, m('19:00')).now).toEqual([])
  })

  it('after the last entry: nothing now or next, all earlier', () => {
    const t = todayModel(v, m('20:00'))
    expect(t.now).toEqual([])
    expect(t.next).toBeNull()
    expect(t.later).toEqual([])
    expect(titles(t.earlier)).toEqual(['standup', 'review', 'lunch', 'no end'])
  })

  it('a ticked entry is not now or next, but stays in the list', () => {
    const ticked = dayView(TODAY, TODAY, [item({ title: 'a', start: '10:00', end: '11:00', done: true, completedOn: TODAY }), item({ title: 'b', start: '12:00', end: '13:00' })], new Map())
    const t = todayModel(ticked, m('10:30'))
    expect(t.now).toEqual([])
    expect(t.next?.title).toBe('b')
    expect(titles(t.later)).toEqual(['a'])
  })

  it('tasks: overdue, carried, today; done ones apart', () => {
    const t = todayModel(v, m('09:00'))
    expect(t.tasks.map((x) => `${x.section}:${x.inst.title}`)).toEqual(['overdue:call bank', 'carried:plants', 'tasks:send invoice'])
    expect(t.doneTasks.map((x) => x.inst.title)).toEqual(['dry cleaning'])
  })

  it('no entries at all', () => {
    const t = todayModel(dayView(TODAY, TODAY, [], new Map()), m('09:00'))
    expect([t.now, t.later, t.earlier, t.tasks]).toEqual([[], [], [], []])
    expect(t.next).toBeNull()
  })

  it('minutesLabel', () => {
    expect([minutesLabel(0), minutesLabel(8), minutesLabel(60), minutesLabel(80), minutesLabel(125)]).toEqual(['1 min', '8 min', '1 h', '1 h 20 min', '2 h 5 min'])
  })
})
