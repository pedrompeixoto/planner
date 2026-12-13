import { describe, expect, it } from 'vitest'
import { dayView, indexOccurrences, instancesBetween } from '../src/agenda'
import { item, occ, repeat } from './fixtures'

const TODAY = '2026-12-14'
const keys = (xs: { title: string }[]) => xs.map((x) => x.title)

describe('dayView, single items', () => {
  const items = [
    item({ title: 'meeting', start: '10:00', end: '11:00' }),
    item({ title: 'early', start: '08:00', end: '09:00' }),
    item({ title: 'today task', sortKey: 'a1' }),
    item({ title: 'old rollover', date: '2026-12-10', rollover: true }),
    item({ title: 'old overdue', date: '2026-12-11', rollover: false }),
    item({ title: 'old timed', date: '2026-12-11', start: '09:00', end: '10:00' }),
    item({ title: 'carried and done today', date: '2026-12-10', done: true, completedOn: TODAY }),
    item({ title: 'done yesterday', date: '2026-12-12', done: true, completedOn: '2026-12-13' }),
    item({ title: 'deleted', deleted: true }),
    item({ title: 'tomorrow', date: '2026-12-15' }),
  ]

  it('today', () => {
    const v = dayView(TODAY, TODAY, items, new Map())
    expect(keys(v.timed)).toEqual(['early', 'meeting'])
    expect(keys(v.dayTasks).sort()).toEqual(['carried and done today', 'today task'])
    expect(keys(v.carried)).toEqual(['old rollover'])
    expect(keys(v.overdue)).toEqual(['old overdue'])
  })

  it('other days have no carried or overdue sections', () => {
    const v = dayView('2026-12-15', TODAY, items, new Map())
    expect(keys(v.dayTasks)).toEqual(['tomorrow'])
    expect(v.carried).toEqual([])
    expect(v.overdue).toEqual([])
  })

  it('a done task shows on its own date and on the day it was completed', () => {
    expect(keys(dayView('2026-12-12', TODAY, items, new Map()).dayTasks)).toEqual(['done yesterday'])
    expect(keys(dayView('2026-12-13', TODAY, items, new Map()).dayTasks)).toEqual(['done yesterday'])
  })
})

describe('recurring items', () => {
  const weekly = item({ id: 's1', title: 'standup', date: '2026-12-07', start: '09:00', end: '09:15', repeat: repeat({ freq: 'weekly', weekdays: [1, 3] }) })

  it('expands into instances with overrides', () => {
    const occs = indexOccurrences([
      occ(weekly, '2026-12-14', { start: '10:00', end: '10:15', title: 'late standup' }),
      occ(weekly, '2026-12-16', { cancelled: true }),
    ])
    const v = dayView('2026-12-14', TODAY, [weekly], occs)
    expect(v.timed.map((i) => [i.title, i.start, i.end, i.key])).toEqual([['late standup', '10:00', '10:15', 's1:2026-12-14']])
    expect(dayView('2026-12-16', TODAY, [weekly], occs).timed).toEqual([])
  })

  it('moves an occurrence to another day', () => {
    const occs = indexOccurrences([occ(weekly, '2026-12-16', { date: '2026-12-18' })])
    expect(dayView('2026-12-16', TODAY, [weekly], occs).timed).toEqual([])
    const moved = dayView('2026-12-18', TODAY, [weekly], occs).timed
    expect(moved.map((i) => [i.date, i.originalDate])).toEqual([['2026-12-18', '2026-12-16']])
    const range = instancesBetween([weekly], occs, '2026-12-14', '2026-12-20')
    expect(range.map((i) => i.date)).toEqual(['2026-12-14', '2026-12-18'])
  })

  it('a missed recurring day task leaves one carried item, not seven', () => {
    const trash = item({ id: 's2', title: 'trash', date: '2026-12-01', repeat: repeat({ freq: 'weekly', weekdays: [2] }) })
    // Tuesdays: 1, 8 (done), 15 … today is Monday 14 → last past occurrence is the 8th
    const done8 = indexOccurrences([occ(trash, '2026-12-08', { done: true, completedOn: '2026-12-08' })])
    expect(dayView(TODAY, TODAY, [trash], done8).carried).toEqual([])
    const v = dayView(TODAY, TODAY, [trash], new Map())
    expect(v.carried.map((i) => i.originalDate)).toEqual(['2026-12-08'])

    const daily = item({ id: 's3', title: 'meds', date: '2026-12-01', rollover: false, repeat: repeat({}) })
    const dv = dayView(TODAY, TODAY, [daily], new Map())
    // today's occurrence stands in for the missed ones
    expect(dv.overdue).toEqual([])
    expect(dv.dayTasks.map((i) => i.originalDate)).toEqual([TODAY])
  })

  it('a carried recurring task completed today shows as done today', () => {
    const trash = item({ id: 's4', title: 'trash', date: '2026-12-01', repeat: repeat({ freq: 'weekly', weekdays: [2] }) })
    const occs = indexOccurrences([occ(trash, '2026-12-08', { done: true, completedOn: TODAY })])
    const v = dayView(TODAY, TODAY, [trash], occs)
    expect(v.carried).toEqual([])
    expect(v.dayTasks.map((i) => [i.originalDate, i.done])).toEqual([['2026-12-08', true]])
  })

  it('timed series never carry over', () => {
    expect(dayView('2026-12-15', '2026-12-15', [weekly], new Map()).overdue).toEqual([])
  })
})
