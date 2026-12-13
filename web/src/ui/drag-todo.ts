// Todo drag and drop: reorder, nest by dropping onto an item, change level by
// dragging sideways (24 px per level). One write on drop.

import type { Accessor } from 'solid-js'
import { store } from '../core/app'
import { isAncestor, safeBetween, type Row, type Tree } from '../domain/tree'
import { ghost, startDrag } from './drag'

const ROW_H = 30
const INDENT = 24

type Target =
  | { kind: 'onto'; row: number }
  | { kind: 'between'; slot: number; depth: number }

export function startTodoDrag(
  e: PointerEvent,
  row: Row,
  tree: Accessor<Tree>,
  rows: Accessor<Row[]>,
  index: number,
  _folded: Accessor<ReadonlySet<string>>,
  focus: (id: string) => void,
) {
  const scroller = (e.currentTarget as HTMLElement).closest('.vlist') as HTMLElement | null
  if (!scroller) return
  const inner = scroller.firstElementChild as HTMLElement
  const rs = rows()
  // the dragged block: the row and its visible descendants
  let blockEnd = index + 1
  while (blockEnd < rs.length && rs[blockEnd]!.depth > row.depth) blockEnd++

  let listTop = 0
  let g: ReturnType<typeof ghost> | null = null
  let indicator: HTMLDivElement | null = null
  let target: Target | null = null

  const compute = (y: number, dx: number): Target | null => {
    const pos = y - listTop + scroller.scrollTop
    const i = Math.floor(pos / ROW_H)
    const frac = pos / ROW_H - i
    const overSelf = i >= index && i < blockEnd
    if (!overSelf && i >= 0 && i < rs.length && frac > 0.3 && frac < 0.7) return { kind: 'onto', row: i }
    let slot = Math.max(0, Math.min(rs.length, frac >= 0.5 ? i + 1 : i))
    // over itself, or the gap it came from: same place, maybe another level
    if (overSelf || (slot > index && slot <= blockEnd)) slot = index
    const above = rowAbove(slot)
    const below = rowBelow(slot)
    const max = above ? above.depth + 1 : 0
    const min = below ? Math.min(below.depth, max) : 0
    const depth = Math.max(min, Math.min(max, row.depth + Math.round(dx / INDENT)))
    return { kind: 'between', slot, depth }
  }
  const rowAbove = (slot: number) => {
    for (let k = slot - 1; k >= 0; k--) if (k < index || k >= blockEnd) return rs[k]!
    return null
  }
  const rowBelow = (slot: number) => {
    for (let k = slot; k < rs.length; k++) if (k < index || k >= blockEnd) return rs[k]!
    return null
  }

  const show = (t: Target | null) => {
    if (!indicator) return
    if (!t) {
      indicator.style.display = 'none'
      return
    }
    indicator.style.display = 'block'
    if (t.kind === 'onto') {
      indicator.className = 'drop-onto'
      indicator.style.transform = `translate3d(0, ${t.row * ROW_H}px, 0)`
      indicator.style.left = `${12 + rs[t.row]!.depth * INDENT}px`
    } else {
      indicator.className = 'drop-line'
      indicator.style.transform = `translate3d(0, ${t.slot * ROW_H - 1}px, 0)`
      indicator.style.left = `${12 + t.depth * INDENT}px`
    }
  }

  startDrag(e, {
    scrollers: [scroller],
    start: (m) => {
      listTop = inner.getBoundingClientRect().top + scroller.scrollTop
      g = ghost(row.task.title + (blockEnd - index > 1 ? `  +${blockEnd - index - 1}` : ''))
      g.at(m.x, m.y)
      indicator = document.createElement('div')
      inner.appendChild(indicator)
      scroller.classList.add('drag-active')
    },
    move: (m) => {
      g?.at(m.x, m.y)
      target = compute(m.y, m.dx)
      show(target)
    },
    drop: () => {
      cleanup()
      if (target) apply(target)
    },
    cancel: cleanup,
  })

  function cleanup() {
    g?.remove()
    indicator?.remove()
    scroller?.classList.remove('drag-active')
  }

  function apply(t: Target) {
    const tr = tree()
    const id = row.task.id
    let parentId: string | null
    let sortKey: string
    if (t.kind === 'onto') {
      const p = rs[t.row]!.task
      if (p.id === id || isAncestor(tr, id, p.id)) return
      const kids = (tr.children.get(p.id) ?? []).filter((c) => c.id !== id)
      parentId = p.id
      sortKey = safeBetween(kids.length ? kids[kids.length - 1]!.sortKey : null, null)
    } else {
      // parent: nearest row above the slot at depth - 1; previous sibling: nearest at depth
      let parent: string | null = null
      let prev: string | null = null
      for (let k = t.slot - 1; k >= 0; k--) {
        if (k >= index && k < blockEnd) continue
        const r = rs[k]!
        if (r.depth === t.depth && prev === null) prev = r.task.id
        if (r.depth < t.depth) {
          parent = r.task.id
          break
        }
      }
      if (parent && (parent === id || isAncestor(tr, id, parent))) return
      const sib = (tr.children.get(parent ?? '') ?? []).filter((c) => c.id !== id)
      const pi = prev ? sib.findIndex((c) => c.id === prev) : -1
      parentId = parent
      sortKey = safeBetween(pi >= 0 ? sib[pi]!.sortKey : null, pi + 1 < sib.length ? sib[pi + 1]!.sortKey : null)
    }
    const cur = store.peek('task', id)
    if (!cur) return
    if (t.kind === 'between' && t.slot === index && t.depth === row.depth) return // dropped where it started
    store.commit([{ ...cur, parentId, sortKey }], 'drag')
    focus(id)
  }
}
