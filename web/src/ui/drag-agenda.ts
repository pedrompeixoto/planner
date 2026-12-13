// Agenda drag and drop (spec/drag-and-drop.md "Agenda"): move / resize timed entries,
// switch between timed and day task, reorder day tasks, move across days.
// Nothing is written while dragging; one edit on drop (with the scope prompt for
// occurrences of a repeating event).

import { addDays, fromMinutes, keyBetween, toMinutes, type Instance, type LocalDate } from '@planner/shared'
import type { Accessor } from 'solid-js'
import { store } from '../core/app'
import { editInst } from './agenda-actions'
import type { Entry } from './day-model'
import { ghost, startDrag } from './drag'
import { agendaDate, setAgendaDate } from './state'

const PX_PER_HOUR = 48
const EDGE_HOVER_MS = 600

export interface GridRefs {
  gridScroller: () => HTMLElement
  tasksPane: () => HTMLElement
  range: Accessor<[number, number]>
  canChangeDay: boolean
}

const snap = (min: number, shift: boolean) => {
  const step = shift ? 5 : 15
  return Math.round(min / step) * step
}
const clampDay = (m: number) => Math.max(0, Math.min(24 * 60 - 15, m))
const label = (s: number, e: number) => `${fromMinutes(s)}–${fromMinutes(Math.min(e, 24 * 60 - 1))}`
const inside = (r: DOMRect, x: number, y: number) => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom

/** Hovering past the left/right edge of the day view for 600 ms changes the day. */
function edgeHover(refs: GridRefs, onChange: (delta: number) => void) {
  let timer: ReturnType<typeof setTimeout> | undefined
  let side = 0
  return {
    update(x: number) {
      if (!refs.canChangeDay) return
      const left = refs.gridScroller().getBoundingClientRect().left
      const right = refs.tasksPane().getBoundingClientRect().right
      const s = x < left + 6 ? -1 : x > right - 6 ? 1 : 0
      if (s === side) return
      side = s
      clearTimeout(timer)
      if (s) {
        const tick = () => {
          onChange(s)
          timer = setTimeout(tick, EDGE_HOVER_MS)
        }
        timer = setTimeout(tick, EDGE_HOVER_MS)
      }
    },
    stop() {
      clearTimeout(timer)
    },
  }
}

/** Minute of the day under the pointer in the hour grid. */
function minuteAt(refs: GridRefs, y: number) {
  const sc = refs.gridScroller()
  const r = sc.getBoundingClientRect()
  return refs.range()[0] * 60 + ((y - r.top + sc.scrollTop) * 60) / PX_PER_HOUR
}

export function startGridDrag(e: PointerEvent, inst: Instance, refs: GridRefs, date: () => LocalDate, resize: boolean) {
  if (!inst.start) return
  const block = e.currentTarget as HTMLElement
  const s0 = toMinutes(inst.start)
  const e0 = inst.end ? toMinutes(inst.end) : s0 + 60
  const len = e0 - s0
  const startDate = date()
  let grab = 0
  let dayDelta = 0
  let g: ReturnType<typeof ghost> | null = null
  let result: { s: number; e: number; toTasks: boolean } = { s: s0, e: e0, toTasks: false }
  const edge = edgeHover(refs, (d) => {
    dayDelta += d
    setAgendaDate(addDays(startDate, dayDelta))
  })

  startDrag(e, {
    scrollers: [refs.gridScroller()],
    start: (m) => {
      grab = minuteAt(refs, e.clientY) - s0
      g = ghost(label(s0, e0), 'time-ghost')
      g.at(m.x, m.y)
      block.classList.add('dragging')
    },
    move: (m) => {
      edge.update(m.x)
      const toTasks = !resize && inside(refs.tasksPane().getBoundingClientRect(), m.x, m.y)
      const at = minuteAt(refs, m.y)
      if (resize) {
        const end = Math.max(s0 + 15, Math.min(24 * 60 - 1, snap(at, m.shift)))
        result = { s: s0, e: end, toTasks: false }
        block.style.height = `${Math.max(18, ((end - s0) * PX_PER_HOUR) / 60 - 2)}px`
      } else {
        const st = clampDay(snap(at - grab, m.shift))
        result = { s: st, e: Math.min(st + len, 24 * 60 - 1), toTasks }
        block.style.transform = toTasks ? '' : `translate3d(0, ${((st - s0) * PX_PER_HOUR) / 60}px, 0)`
        block.classList.toggle('to-tasks', toTasks)
      }
      const dayNote = dayDelta ? ` · ${dayDelta > 0 ? '+' : ''}${dayDelta}d` : ''
      g!.el.textContent = (result.toTasks ? '→ day task' : label(result.s, result.e)) + dayNote
      g!.at(m.x, m.y)
    },
    drop: () => {
      cleanup()
      const newDate = addDays(startDate, dayDelta)
      if (result.toTasks) {
        void editInst(inst, { start: null, end: null, ...(dayDelta ? { date: newDate } : {}) }, 'drag')
        return
      }
      if (result.s === s0 && result.e === e0 && !dayDelta) return
      void editInst(
        inst,
        { start: fromMinutes(result.s), end: fromMinutes(result.e), ...(dayDelta ? { date: newDate } : {}) },
        resize ? 'resize' : 'drag',
      )
    },
    cancel: () => {
      cleanup()
      if (dayDelta) setAgendaDate(startDate)
    },
  })

  function cleanup() {
    edge.stop()
    g?.remove()
    block.classList.remove('dragging', 'to-tasks')
    block.style.transform = ''
    block.style.height = ''
  }
}

/** Day tasks (and carried / overdue ones): reorder, drop into the grid, change day. */
export function startTaskDrag(e: PointerEvent, entry: Entry, date: () => LocalDate, refs: GridRefs) {
  const row = e.currentTarget as HTMLElement
  const inst = entry.inst
  const startDate = date()
  let dayDelta = 0
  let g: ReturnType<typeof ghost> | null = null
  let line: HTMLDivElement | null = null
  let rows: { key: string; sortKey: string; top: number; bottom: number }[] = []
  let list: HTMLElement | null = null
  let result: { kind: 'none' } | { kind: 'grid'; s: number } | { kind: 'list'; index: number } = { kind: 'none' }
  const edge = edgeHover(refs, (d) => {
    dayDelta += d
    setAgendaDate(addDays(startDate, dayDelta))
  })

  startDrag(e, {
    scrollers: [refs.tasksPane(), refs.gridScroller()],
    start: (m) => {
      list = refs.tasksPane().querySelector('.day-tasks')
      rows = [...(list?.querySelectorAll<HTMLElement>('.irow:not(.draft)') ?? [])].map((el) => {
        const r = el.getBoundingClientRect()
        const key = el.dataset.key!
        return { key, sortKey: '', top: r.top, bottom: r.bottom }
      })
      g = ghost(inst.title)
      g.at(m.x, m.y)
      row.classList.add('dragging')
      line = document.createElement('div')
      line.className = 'drop-line fixed'
      document.body.appendChild(line)
    },
    move: (m) => {
      edge.update(m.x)
      g!.at(m.x, m.y)
      const dayNote = dayDelta ? ` · ${dayDelta > 0 ? '+' : ''}${dayDelta}d` : ''
      if (inside(refs.gridScroller().getBoundingClientRect(), m.x, m.y)) {
        const s = clampDay(snap(minuteAt(refs, m.y), m.shift))
        result = { kind: 'grid', s }
        g!.el.textContent = label(s, s + 60) + dayNote
        g!.el.classList.add('time-ghost')
        line!.style.display = 'none'
        return
      }
      g!.el.classList.remove('time-ghost')
      g!.el.textContent = inst.title + dayNote
      const lr = list?.getBoundingClientRect()
      if (lr && m.x >= lr.left && m.x <= lr.right && !dayDelta) {
        let index = rows.length
        for (let k = 0; k < rows.length; k++) {
          if (m.y < (rows[k]!.top + rows[k]!.bottom) / 2) {
            index = k
            break
          }
        }
        result = { kind: 'list', index }
        const y = index < rows.length ? rows[index]!.top : (rows[rows.length - 1]?.bottom ?? lr.top + 4)
        line!.style.display = 'block'
        line!.style.width = `${lr.width}px`
        line!.style.transform = `translate3d(${lr.left}px, ${y - 1}px, 0)`
      } else {
        result = { kind: dayDelta ? 'list' : 'none', index: 0 } as typeof result
        line!.style.display = 'none'
      }
    },
    drop: () => {
      cleanup()
      const newDate = addDays(startDate, dayDelta)
      if (result.kind === 'grid') {
        const s = result.s
        void editInst(inst, { start: fromMinutes(s), end: fromMinutes(Math.min(s + 60, 24 * 60 - 1)), date: newDate }, 'drag')
        return
      }
      if (result.kind !== 'list') return
      if (dayDelta) return void editInst(inst, { date: newDate }, 'drag')
      // reorder among the day's tasks (sort keys belong to the item or series)
      const sortKeyOf = (key: string) => store.peek('agenda', key.split(':')[0]!)?.sortKey ?? null
      const others = rows.filter((r) => r.key !== inst.key)
      const before = rows.slice(0, result.index).filter((r) => r.key !== inst.key).length
      const a = before > 0 ? sortKeyOf(others[before - 1]!.key) : null
      const b = before < others.length ? sortKeyOf(others[before]!.key) : null
      const sortKey = a !== null && b !== null && a >= b ? keyBetween(a, null) : keyBetween(a, b)
      if (entry.section === 'tasks') {
        if (sortKey !== inst.item.sortKey) store.commit([{ ...inst.item, sortKey }], 'reorder')
        return
      }
      // a carried-over / overdue task dropped into the list moves to this day
      if (inst.originalDate === null) store.commit([{ ...inst.item, date: startDate, sortKey }], 'drag')
      else void editInst(inst, { date: startDate }, 'drag')
    },
    cancel: () => {
      cleanup()
      if (dayDelta) setAgendaDate(startDate)
    },
  })

  function cleanup() {
    edge.stop()
    g?.remove()
    line?.remove()
    row.classList.remove('dragging')
  }
}

/** Week view: drag an entry to another day column. */
export function startWeekDrag(e: PointerEvent, inst: Instance, fromDate: LocalDate, container: HTMLElement) {
  const el = e.currentTarget as HTMLElement
  let cols: { date: string; left: number; right: number }[] = []
  let g: ReturnType<typeof ghost> | null = null
  let target: string | null = null
  startDrag(e, {
    start: (m) => {
      cols = [...container.querySelectorAll<HTMLElement>('.week-col')].map((c) => {
        const r = c.getBoundingClientRect()
        return { date: c.dataset.date!, left: r.left, right: r.right }
      })
      g = ghost(inst.title)
      g.at(m.x, m.y)
      el.classList.add('dragging')
    },
    move: (m) => {
      g!.at(m.x, m.y)
      const c = cols.find((c) => m.x >= c.left && m.x < c.right)
      target = c?.date ?? null
      for (const col of container.querySelectorAll<HTMLElement>('.week-col'))
        col.classList.toggle('drop-target', col.dataset.date === target && target !== fromDate)
    },
    drop: () => {
      cleanup()
      if (target && target !== fromDate) {
        const shownOn = fromDate
        const delta = Math.round((Date.parse(target) - Date.parse(shownOn)) / 86_400_000)
        // carried-over items are shown on today; move relative to where they show
        void editInst(inst, { date: inst.date === shownOn ? target : addDays(shownOn, delta) }, 'drag')
        if (agendaDate() === fromDate) setAgendaDate(target)
      }
    },
    cancel: cleanup,
  })
  function cleanup() {
    g?.remove()
    el.classList.remove('dragging')
    for (const col of container.querySelectorAll<HTMLElement>('.week-col')) col.classList.remove('drop-target')
  }
}
