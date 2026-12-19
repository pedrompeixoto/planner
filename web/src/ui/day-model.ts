// Cursor, draft and key bindings for one agenda day. Used by the Agenda day view
// and the Today screen. The cursor runs over [timed entries..., day tasks...].

import {
  addDays,
  compareKeys,
  dayView,
  instancesBetween,
  fromMinutes,
  keyBetween,
  toMinutes,
  type DayView,
  type Instance,
  type LocalDate,
} from '@planner/shared'
import { createMemo, createSignal, type Accessor } from 'solid-js'
import { store } from '../core/app'
import { today } from '../core/clock'
import { data } from '../core/derived'
import type { Binding } from '../keys/keymap'
import {
  atCommand,
  createFromQuickAdd,
  editInst,
  editReminder,
  moveDays,
  removeInsts,
  repeatCommand,
  resize,
  shiftTime,
  toggleInst,
  toggleRollover,
} from './agenda-actions'
import { matchesWords, queryWords } from '../domain/match'
import { describeQuickAdd, parseQuickAdd } from '../domain/quickadd'
import { formatShortDate } from './format'
import type { ListApi } from './list'
import { editor, flash, setDetails, setEditor, setQuickPreview } from './state'

export type Section = 'timed' | 'overdue' | 'carried' | 'tasks'
export interface Entry {
  inst: Instance
  section: Section
}

export interface Draft {
  pane: 'grid' | 'tasks'
  /** index in the tasks list where the draft row shows */
  at: number
  after: string | null
  before: string | null
}

/** How far `/` `n` `N` look on the Agenda before giving up. */
export const SEARCH_DAYS = 366

/** Order of entries within a day, as the day view lists them: timed by start, then day tasks. */
function dayOrder(a: Instance, b: Instance): number {
  if (a.start && b.start) return a.start < b.start ? -1 : a.start > b.start ? 1 : 0
  if (a.start || b.start) return a.start ? -1 : 1
  return compareKeys(a.item.sortKey, b.item.sortKey)
}

/**
 * `setDate` given (Agenda): search continues into later / earlier days.
 * Without it (Today): search stays on the day.
 */
export function createDayModel(date: Accessor<LocalDate>, setDate?: (d: LocalDate) => void) {
  const view = createMemo<DayView>(() => dayView(date(), today(), data.agenda(), data.occurrences()))
  const entries = createMemo<Entry[]>(() => {
    const v = view()
    return [
      ...v.timed.map((inst) => ({ inst, section: 'timed' as const })),
      ...v.overdue.map((inst) => ({ inst, section: 'overdue' as const })),
      ...v.carried.map((inst) => ({ inst, section: 'carried' as const })),
      ...v.dayTasks.map((inst) => ({ inst, section: 'tasks' as const })),
    ]
  })
  const gridCount = () => view().timed.length

  const [cursorKey, setCursorKey] = createSignal<string | null>(null)
  const [pane, setPane] = createSignal<'grid' | 'tasks'>('tasks')
  let lastIndex = 0
  const cursor = createMemo(() => {
    const k = cursorKey()
    const es = entries()
    const i = k === null ? -1 : es.findIndex((e) => e.inst.key === k)
    if (i >= 0) return (lastIndex = i)
    return (lastIndex = Math.max(0, Math.min(es.length - 1, lastIndex)))
  })
  const setCursor = (i: number) => {
    const e = entries()[i]
    if (!e) return
    lastIndex = i
    setCursorKey(e.inst.key)
    setPane(e.section === 'timed' ? 'grid' : 'tasks')
  }
  const focusKey = (key: string) => {
    const i = entries().findIndex((e) => e.inst.key === key)
    if (i >= 0) setCursor(i)
    else setCursorKey(key)
  }
  const cur = (): Entry | undefined => entries()[cursor()]
  const curInst = () => cur()?.inst

  // ---- new items -------------------------------------------------------------------
  const [draft, setDraft] = createSignal<Draft | null>(null)
  const [draftText, setDraftText] = createSignal('')
  /** a new entry being typed in the grid: its box, from the times typed so far */
  const draftSlot = createMemo(() => {
    const d = draft()
    if (d?.pane !== 'grid' || editor()?.key !== 'draft') return null
    const q = parseQuickAdd(draftText(), date())
    if (!q.start) return null
    const from = toMinutes(q.start)
    const end = q.end ? toMinutes(q.end) : 0
    return { from, to: end > from ? end : from + 60, title: q.title }
  })

  function open(below: boolean) {
    const es = entries()
    const e = cur()
    const tasks = view().dayTasks
    const p = es.length ? (e?.section === 'timed' ? 'grid' : 'tasks') : pane()
    let prefill = ''
    let at = tasks.length
    let after: string | null = tasks.length ? tasks[tasks.length - 1]!.item.sortKey : null
    let before: string | null = null
    if (p === 'grid') {
      const end = e?.inst.end ?? e?.inst.start
      const min = end ? toMinutes(end) : Math.max(new Date().getHours() + 1, 8) * 60
      prefill = fromMinutes(Math.min(min, 23 * 60)) + ' '
    } else if (e && e.section === 'tasks') {
      const i = tasks.findIndex((t) => t.key === e.inst.key)
      const sorted = tasks.map((t) => t.item.sortKey)
      at = below ? i + 1 : i
      after = at > 0 ? sorted[at - 1]! : null
      before = at < sorted.length ? sorted[at]! : null
      if (after !== null && before !== null && after >= before) before = null
    }
    startDraft({ pane: p, at, after, before }, prefill)
  }

  /** Click on empty space: `minute` = an entry from there to `end` (default 1 h), null = a day task at the end. */
  function openAt(minute: number | null, end?: number) {
    const tasks = view().dayTasks
    const after = tasks.length ? tasks[tasks.length - 1]!.item.sortKey : null
    let prefill = ''
    if (minute !== null) {
      const st = Math.max(0, Math.min(23 * 60, minute))
      const en = Math.max(st + 15, Math.min(end ?? st + 60, 23 * 60 + 59))
      prefill = `${fromMinutes(st)}-${fromMinutes(en)} `
    }
    setPane(minute === null ? 'tasks' : 'grid')
    startDraft({ pane: minute === null ? 'tasks' : 'grid', at: tasks.length, after, before: null }, prefill)
  }

  function startDraft(d: Draft, prefill: string) {
    setDraft(d)
    setDraftText(prefill)
    setEditor({
      key: 'draft',
      text: prefill,
      caret: 'end',
      onInput: (text) => {
        setDraftText(text)
        const p = describeQuickAdd(text, date())
        setQuickPreview(p.parts.length || p.problems.length ? p : null)
      },
      // plain words; the codes are in the ? overlay and the preview teaches them as you type
      placeholder: date() === today() ? 'Add for today — try 9:30 Call' : `Add to ${formatShortDate(date())} — try 14:00 Dentist`,
      save: (text) => {
        const d = draft()
        setDraft(null)
        setQuickPreview(null)
        if (!d || !text.trim()) return
        const id = createFromQuickAdd(text, date(), d.after, d.before)
        if (id) focusKey(id)
      },
      cancel: () => {
        setDraft(null)
        setQuickPreview(null)
      },
    })
  }

  function edit(caret: 'start' | 'end' | 'all') {
    const inst = curInst()
    if (!inst) return
    setEditor({
      key: inst.key,
      text: inst.title,
      caret,
      save: (text) => {
        const t = text.trim()
        if (t && t !== inst.title) void editInst(inst, { title: t }, 'rename')
      },
    })
  }

  /** J/K: timed entries move 15 min; day tasks reorder. */
  function moveBy(n: number) {
    const e = cur()
    if (!e) return
    if (e.section === 'timed') return shiftTime(e.inst, 15 * n)
    if (e.section !== 'tasks') return flash('Move it to a day first: [ or ]')
    const tasks = view().dayTasks
    const i = tasks.findIndex((t) => t.key === e.inst.key)
    const j = Math.max(0, Math.min(tasks.length - 1, i + n))
    if (i < 0 || i === j) return
    const rest = tasks.filter((_, k) => k !== i)
    const a = j > 0 ? rest[j - 1]!.item.sortKey : null
    const b = j < rest.length ? rest[j]!.item.sortKey : null
    let key: string
    try {
      key = keyBetween(a, b)
    } catch {
      key = keyBetween(a, null)
    }
    store.commit([{ ...e.inst.item, sortKey: key }], 'reorder')
  }

  function toggle(count: number) {
    const es = entries().slice(cursor(), cursor() + count)
    for (const e of es) toggleInst(e.inst)
  }

  function remove(count: number) {
    void removeInsts(entries().slice(cursor(), cursor() + count).map((e) => e.inst))
  }

  function switchPane() {
    const next = pane() === 'grid' ? 'tasks' : 'grid'
    setPane(next)
    const i = next === 'grid' ? 0 : gridCount()
    if ((next === 'grid' && gridCount() > 0) || (next === 'tasks' && entries().length > gridCount())) setCursor(i)
  }

  /** `/` `n` `N`: rest of this day first, then day by day up to SEARCH_DAYS away. */
  function searchAll(query: string, dir: 1 | -1): number | null {
    const words = queryWords(query)
    if (!words.length) return null
    const hit = (i: Instance) => matchesWords(words, i.title, i.notes)
    const es = entries()
    for (let i = cursor() + dir; i >= 0 && i < es.length; i += dir) if (hit(es[i]!.inst)) return i
    if (!setDate) return null
    const d0 = date()
    const from = dir === 1 ? addDays(d0, 1) : addDays(d0, -SEARCH_DAYS)
    const to = dir === 1 ? addDays(d0, SEARCH_DAYS) : addDays(d0, -1)
    const found = instancesBetween(data.agenda(), data.occurrences(), from, to)
      .filter((i) => !i.cancelled && hit(i))
      .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : dayOrder(a, b)))
    const pick = dir === 1 ? found[0] : found[found.length - 1]
    if (!pick) return null
    setDate(pick.date)
    focusKey(pick.key)
    flash(`${formatShortDate(pick.date)} · ${pick.title}`)
    const i = entries().findIndex((e) => e.inst.key === pick.key)
    return i >= 0 ? i : null
  }

  const api: ListApi = {
    len: () => entries().length,
    searchAll,
    searchScope: setDate ? ' (±1 year)' : '',
    cursor,
    setCursor,
    titleAt: (i) => entries()[i]?.inst.title ?? '',
    toggle,
    openBelow: () => open(true),
    openAbove: () => open(false),
    edit,
    details: () => curInst() && setDetails({ kind: 'agenda', key: curInst()!.key }),
    remove,
    moveBy,
  }

  const withInst = (fn: (i: Instance) => void) => () => {
    const i = curInst()
    if (i) fn(i)
  }

  const bindings: Binding[] = [
    { keys: '<Tab>', desc: 'Switch hour grid / day tasks', group: 'Agenda', run: switchPane },
    { keys: 'r', desc: 'Toggle rollover', group: 'Agenda', run: withInst(toggleRollover) },
    { keys: 'R', desc: 'Add / edit reminder', group: 'Agenda', run: withInst((i) => void editReminder(i)) },
    {
      keys: '>',
      desc: 'Timed entry 15 min longer',
      group: 'Agenda',
      run: (c) => withInst((i) => (i.start ? resize(i, 15 * (c ?? 1)) : flash('Only timed entries have a length')))(),
    },
    {
      keys: '<',
      desc: 'Timed entry 15 min shorter',
      group: 'Agenda',
      run: (c) => withInst((i) => (i.start ? resize(i, -15 * (c ?? 1)) : flash('Only timed entries have a length')))(),
    },
    { keys: '[', desc: 'Move to previous day', group: 'Agenda', run: (c) => withInst((i) => moveDays(i, -(c ?? 1)))() },
    { keys: ']', desc: 'Move to next day', group: 'Agenda', run: (c) => withInst((i) => moveDays(i, c ?? 1))() },
  ]

  const commands = {
    at: (a: string) => {
      const i = curInst()
      if (i) atCommand(i, a)
      else flash('Select an entry first', true)
    },
    repeat: (a: string) => {
      const i = curInst()
      if (i) repeatCommand(i, a)
      else flash('Select an entry first', true)
    },
  }

  return {
    view,
    entries,
    gridCount,
    cursor,
    setCursor,
    focusKey,
    cursorKey,
    pane,
    draft,
    draftSlot,
    api,
    bindings,
    commands,
    curInst,
    openAt,
  }
}

export type DayModel = ReturnType<typeof createDayModel>

/** Hours shown in the grid: the setting, widened to fit every entry. */
export function gridRange(timed: Instance[], startHour: number, endHour: number): [number, number] {
  let s = startHour
  let e = endHour
  for (const i of timed) {
    if (!i.start) continue
    s = Math.min(s, Math.floor(toMinutes(i.start) / 60))
    e = Math.max(e, Math.ceil(toMinutes(i.end ?? i.start) / 60))
  }
  return [Math.max(0, s), Math.min(24, Math.max(e, s + 1))]
}

/** Side-by-side lanes for overlapping entries. */
export function lanes(timed: Instance[]): Map<string, { lane: number; of: number }> {
  const out = new Map<string, { lane: number; of: number }>()
  const items = timed
    .filter((i) => i.start)
    .map((i) => {
      const s = toMinutes(i.start!)
      return { key: i.key, s, e: Math.max(s + 15, i.end ? toMinutes(i.end) : s + 60) }
    })
    .sort((a, b) => a.s - b.s || b.e - a.e)
  let cluster: { key: string; lane: number }[] = []
  let clusterEnd = -1
  let laneEnds: number[] = []
  const flush = () => {
    for (const c of cluster) out.set(c.key, { lane: c.lane, of: laneEnds.length })
    cluster = []
    laneEnds = []
  }
  for (const it of items) {
    if (it.s >= clusterEnd) flush()
    let lane = laneEnds.findIndex((end) => end <= it.s)
    if (lane < 0) lane = laneEnds.push(0) - 1
    laneEnds[lane] = it.e
    cluster.push({ key: it.key, lane })
    clusterEnd = Math.max(clusterEnd, it.e)
  }
  flush()
  return out
}

export const nextDay = (d: LocalDate, n: number) => addDays(d, n)
