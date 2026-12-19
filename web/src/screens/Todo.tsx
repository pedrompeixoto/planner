import { addDays, isLocalDate, keyBetween, uuidv7, type Task } from '@planner/shared'
import { createEffect, createMemo, createSignal, For, Index, on, onCleanup, onMount, Show, untrack } from 'solid-js'
import { store } from '../core/app'
import { now, today } from '../core/clock'
import { data } from '../core/derived'
import { setting } from '../core/settings'
import type { Draft } from '../core/store'
import { buildTree, indent, move, newPlacement, outdent, subtree, type Placement, type Row } from '../domain/tree'
import { startTodoDrag } from '../ui/drag-todo'
import { InlineEdit } from '../ui/InlineEdit'
import { AddRow, RowMenu } from '../ui/RowMenu'
import { useScreenKeys, type ListApi } from '../ui/list'
import { deleteTasksText } from '../ui/delete-text'
import { askConfirm, askText, editor, flash, folded, setAgendaDate, setDetails, setEditor, setFoldedRaw, setScreen, setShowArchive, showArchive } from '../ui/state'
import { scheduledLabel } from '../ui/format'
import { NotesIcon } from '../ui/NotesIcon'

export const ROW_H = 30
const OVERSCAN = 10

type Display = { kind: 'task'; row: Row } | { kind: 'draft'; depth: number }

/** Parses 'today', 'tomorrow', '+3', or YYYY-MM-DD. */
export function parseDay(s: string): string | null {
  const t = s.trim().toLowerCase()
  if (!t || t === 'today' || t === 't') return today()
  if (t === 'tomorrow' || t === 'tm') return addDays(today(), 1)
  if (/^\+\d+$/.test(t)) return addDays(today(), +t.slice(1))
  return isLocalDate(t) ? t : null
}

export function Todo() {
  const foldedSet = createMemo(() => new Set(folded()))
  const dayStartMs = createMemo(() => {
    const [y, m, d] = today().split('-').map(Number) as [number, number, number]
    return new Date(y, m - 1, d).getTime()
  })
  const tree = createMemo(() =>
    buildTree(data.tasks(), {
      folded: foldedSet(),
      // completed tasks stay visible until the next day, then live in :archive
      isVisible: (t) => showArchive() || !t.done || (t.completedAt ?? 0) >= dayStartMs(),
    }),
  )
  const rows = () => tree().rows
  /** done before today: hidden unless "Show older completed" */
  const olderDone = createMemo(() => data.tasks().filter((t) => t.done && (t.completedAt ?? 0) < dayStartMs()).length)
  /** todo id → where it's scheduled in the agenda (the earliest open entry linked to it) */
  const scheduled = createMemo(() => {
    const m = new Map<string, { date: string; rollover: boolean }>()
    for (const a of data.agenda()) {
      if (!a.taskId || a.deleted || a.done || a.repeat) continue
      const prev = m.get(a.taskId)
      if (!prev || a.date < prev.date) m.set(a.taskId, { date: a.date, rollover: a.rollover })
    }
    return m
  })

  // the cursor follows a task id, so it stays put when rows above change
  const [cursorId, setCursorId] = createSignal<string | null>(null)
  let lastIndex = 0
  const cursor = createMemo(() => {
    const id = cursorId()
    const rs = rows()
    const i = id === null ? -1 : rs.findIndex((r) => r.task.id === id)
    if (i >= 0) return (lastIndex = i)
    return (lastIndex = Math.max(0, Math.min(rs.length - 1, lastIndex)))
  })
  const setCursor = (i: number) => {
    const r = rows()[i]
    if (r) {
      lastIndex = i
      setCursorId(r.task.id)
    }
  }
  const cur = () => rows()[cursor()]

  // ---- new-item draft row ------------------------------------------------------
  const [draft, setDraft] = createSignal<{ index: number; depth: number; place: Placement } | null>(null)

  const display = createMemo<Display[]>(() => {
    const out: Display[] = rows().map((row) => ({ kind: 'task', row }))
    const d = draft()
    if (d) out.splice(d.index, 0, { kind: 'draft', depth: d.depth })
    return out
  })

  function open(below: boolean) {
    const t = tree()
    const r = cur()
    if (!r) {
      startDraft(0, 0, newPlacement(t, null, true, false))
      return
    }
    const i = cursor()
    const expanded = r.childCount > 0 && !r.folded
    const place = newPlacement(t, r.task.id, below, expanded)
    if (!below) return startDraft(i, r.depth, place)
    if (place.parentId === r.task.id) return startDraft(i + 1, r.depth + 1, place)
    let j = i + 1
    while (j < rows().length && rows()[j]!.depth > r.depth) j++
    startDraft(j, r.depth, place)
  }

  function startDraft(index: number, depth: number, place: Placement) {
    setDraft({ index, depth, place })
    setEditor({
      key: 'draft',
      text: '',
      caret: 'end',
      placeholder: 'New task',
      save: (text) => {
        setDraft(null)
        const title = text.trim()
        if (!title) return
        const task: Draft<Task> = {
          type: 'task',
          id: uuidv7(),
          deleted: false,
          title,
          notes: '',
          parentId: place.parentId,
          done: false,
          completedAt: null,
          sortKey: place.sortKey,
          tags: [],
          createdAt: now(),
        }
        store.commit([task], 'add task')
        if (place.parentId) unfold(place.parentId)
        setCursorId(task.id)
      },
      cancel: () => setDraft(null),
    })
  }

  // ---- folding -------------------------------------------------------------------
  const setFolded = (ids: Iterable<string>) => setFoldedRaw([...new Set(ids)])
  const unfold = (id: string) => foldedSet().has(id) && setFolded([...foldedSet()].filter((x) => x !== id))
  function toggleFold() {
    const r = cur()
    if (!r || r.childCount === 0) return
    if (foldedSet().has(r.task.id)) unfold(r.task.id)
    else setFolded([...foldedSet(), r.task.id])
  }

  // ---- actions -------------------------------------------------------------------
  const place = (id: string, p: Placement | null, label: string) => {
    if (!p) return
    const t = store.peek('task', id)
    if (t) store.commit([{ ...t, parentId: p.parentId, sortKey: p.sortKey }], label)
    if (p.parentId) unfold(p.parentId)
  }

  function toggle(count: number) {
    const rs = rows().slice(cursor(), cursor() + count)
    if (!rs.length) return
    const ts = now()
    store.commit(
      rs.map(({ task }) => ({ ...task, done: !task.done, completedAt: task.done ? null : ts })),
      'toggle',
    )
  }

  async function remove(count: number) {
    const t = tree()
    const ids = new Set<string>()
    const picked = rows().slice(cursor(), cursor() + count)
    for (const r of picked) for (const id of subtree(t, r.task.id)) ids.add(id)
    if (!ids.size) return
    if (setting('confirmDelete') && !(await askConfirm(deleteTasksText(picked.map((r) => r.task), ids.size)))) return
    store.commit(
      [...ids].map((id) => ({ ...t.byId.get(id)!, deleted: true })),
      'delete',
    )
    flash(ids.size > 1 ? `Deleted ${ids.size} tasks (u to undo)` : 'Deleted (u to undo)')
  }

  function edit(caret: 'start' | 'end' | 'all') {
    const r = cur()
    if (!r) return
    setEditor({
      key: r.task.id,
      text: r.task.title,
      caret,
      save: (text) => {
        const title = text.trim()
        const t = store.peek('task', r.task.id)
        if (t && title && title !== t.title) store.commit([{ ...t, title }], 'rename')
      },
    })
  }

  async function schedule() {
    const r = cur()
    if (!r) return
    const v = await askText('Schedule on (today, tomorrow, +3, YYYY-MM-DD):', 'today')
    if (v === null) return
    const date = parseDay(v)
    if (!date) return flash(`Not a date: ${v}`, true)
    const existing = data.agenda().filter((a) => a.date === date && !a.start)
    const last = existing.reduce<string | null>((m, a) => (m === null || a.sortKey > m ? a.sortKey : m), null)
    store.commit(
      [
        {
          type: 'agenda',
          id: uuidv7(),
          deleted: false,
          date,
          start: null,
          end: null,
          title: r.task.title,
          notes: '',
          done: false,
          completedOn: null,
          rollover: setting('rolloverDefault'),
          taskId: r.task.id,
          sortKey: keyBetween(last, null),
          repeat: null,
        },
      ],
      'schedule',
    )
    flash(`Scheduled for ${date}`)
  }

  /** Search every task (folded ones too), in tree order. */
  function searchAll(query: string, dir: 1 | -1): number | null {
    const t = tree()
    const order: Task[] = []
    const walk = (p: string) => {
      for (const c of t.children.get(p) ?? []) {
        order.push(c)
        walk(c.id)
      }
    }
    walk('')
    const q = query.toLowerCase()
    const start = Math.max(0, order.findIndex((x) => x.id === cur()?.task.id))
    for (let s = 1; s <= order.length; s++) {
      const x = order[(((start + dir * s) % order.length) + order.length) % order.length]!
      if (!x.title.toLowerCase().includes(q)) continue
      const anc = new Set<string>()
      for (let p = t.parentOf.get(x.id); p; p = t.parentOf.get(p)) anc.add(p)
      if (anc.size) setFolded([...foldedSet()].filter((id) => !anc.has(id)))
      setCursorId(x.id)
      const i = rows().findIndex((r) => r.task.id === x.id)
      return i >= 0 ? i : null
    }
    return null
  }

  // ---- virtual list --------------------------------------------------------------
  let scroller!: HTMLDivElement
  const [scrollTop, setScrollTop] = createSignal(0)
  const [viewH, setViewH] = createSignal(600)
  const first = () => Math.max(0, Math.floor(scrollTop() / ROW_H) - OVERSCAN)
  const slice = createMemo(() => {
    const d = display()
    const f = first()
    const l = Math.min(d.length, Math.ceil((scrollTop() + viewH()) / ROW_H) + OVERSCAN)
    return d.slice(f, l).map((item, k) => ({ item, index: f + k }))
  })
  const cursorDisplay = () => draft()?.index ?? cursor()
  createEffect(
    on(cursorDisplay, (i) => {
      const top = i * ROW_H
      const st = untrack(scrollTop)
      if (top < st) scroller.scrollTop = top
      else if (top + ROW_H > st + untrack(viewH)) scroller.scrollTop = top + ROW_H - untrack(viewH)
    }),
  )
  onMount(() => {
    const ro = new ResizeObserver(() => setViewH(scroller.clientHeight))
    ro.observe(scroller)
    onCleanup(() => ro.disconnect())
  })

  const api: ListApi = {
    len: () => rows().length,
    cursor,
    setCursor,
    titleAt: (i) => rows()[i]?.task.title ?? '',
    pageSize: () => Math.floor(viewH() / ROW_H),
    searchAll,
    toggle,
    openBelow: () => open(true),
    openAbove: () => open(false),
    edit,
    details: () => cur() && setDetails({ kind: 'task', id: cur()!.task.id }),
    remove,
    moveBy: (n) => cur() && place(cur()!.task.id, move(tree(), cur()!.task.id, n), 'move'),
  }

  useScreenKeys('todo', api, [
    { keys: '>', desc: 'Indent (child of item above)', group: 'Todo', run: () => cur() && place(cur()!.task.id, indent(tree(), cur()!.task.id), 'indent') },
    { keys: '<', desc: 'Outdent', group: 'Todo', run: () => cur() && place(cur()!.task.id, outdent(tree(), cur()!.task.id), 'outdent') },
    { keys: 'za', desc: 'Fold / unfold goal', group: 'Todo', run: toggleFold },
    { keys: 'zM', desc: 'Fold all', group: 'Todo', run: () => setFolded(rows().filter((r) => r.childCount > 0).map((r) => r.task.id).concat(folded())) },
    { keys: 'zR', desc: 'Unfold all', group: 'Todo', run: () => setFolded([]) },
    {
      keys: 'gp',
      desc: 'Jump to parent',
      group: 'Todo',
      run: () => {
        const p = cur() && tree().parentOf.get(cur()!.task.id)
        if (p) setCursorId(p)
      },
    },
    { keys: 's', desc: 'Schedule into the agenda', group: 'Todo', run: () => void schedule() },
  ])

  const isEditing = (key: string) => editor()?.key === key

  return (
    <div class="todo">
      <header class="screen-head">
        <h1>Todo</h1>
        <span class="muted">
          {rows().filter((r) => !r.task.done).length} open
        </span>
        <Show when={olderDone()}>
          <button class="head-link" title=":archive" onClick={() => setShowArchive(!showArchive())}>
            {showArchive() ? 'Hide older completed' : `Show older completed (${olderDone()})`}
          </button>
        </Show>
      </header>
      <div class="vlist" ref={scroller} onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}>
        <div class="vlist-inner" style={{ height: `${(display().length + 1) * ROW_H}px` }}>
          <Index each={slice()}>
            {(entry) => {
              const item = () => entry().item
              const task = () => (item().kind === 'task' ? (item() as { row: Row }).row : null)
              return (
                <div
                  class="trow"
                  classList={{
                    cursor: entry().index === cursorDisplay(),
                    done: !!task()?.task.done,
                    goal: (task()?.childCount ?? 0) > 0,
                  }}
                  data-id={task()?.task.id}
                  style={{
                    transform: `translateY(${entry().index * ROW_H}px)`,
                    'padding-left': `${12 + (task()?.depth ?? (item() as { depth: number }).depth ?? 0) * 24}px`,
                  }}
                  onPointerDown={(e) => {
                    const r = task()
                    if (!r) return
                    setCursor(entry().index)
                    startTodoDrag(e, r, tree, rows, entry().index, foldedSet, (id) => setCursorId(id))
                  }}
                  onDblClick={() => task() && edit('end')}
                >
                  <Show
                    when={task()}
                    fallback={
                      <Show when={isEditing('draft')}>
                        <span class="check" />
                        <InlineEdit editor={editor()!} />
                      </Show>
                    }
                  >
                    {(r) => (
                      <>
                        <span
                          class="fold"
                          onClick={(e) => {
                            e.stopPropagation()
                            setCursor(entry().index)
                            toggleFold()
                          }}
                        >
                          <Show when={r().childCount > 0}>
                            <svg width="12" height="12" viewBox="0 0 12 12" classList={{ folded: r().folded }} aria-label={r().folded ? 'Unfold' : 'Fold'}>
                              <path d="M3 4.5l3 3 3-3" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" />
                            </svg>
                          </Show>
                        </span>
                        <span
                          class="check"
                          classList={{ on: r().task.done }}
                          onPointerDown={(e) => e.stopPropagation()}
                          onClick={() => {
                            setCursor(entry().index)
                            toggle(1)
                          }}
                        />
                        <Show when={isEditing(r().task.id)} fallback={<span class="title">{r().task.title}</span>}>
                          <InlineEdit editor={editor()!} />
                        </Show>
                        <For each={r().task.tags}>{(tag) => <span class="tag">#{tag}</span>}</For>
                        <Show when={scheduled().get(r().task.id)}>
                          {(s) => {
                            const l = () => scheduledLabel(s().date, s().rollover, today(), addDays(today(), 1))
                            return (
                              <button
                                class="sched-chip"
                                classList={{ overdue: l().overdue }}
                                title="Scheduled in the agenda — open that day"
                                onPointerDown={(e) => e.stopPropagation()}
                                onClick={(e) => {
                                  e.stopPropagation()
                                  setAgendaDate(s().date < today() ? today() : s().date)
                                  setScreen('agenda')
                                }}
                              >
                                {l().text}
                              </button>
                            )
                          }}
                        </Show>
                        <Show when={r().task.notes}>
                          <NotesIcon />
                        </Show>
                        <Show when={r().childCount > 0}>
                          <span class="progress">
                            <span class="bar" classList={{ full: r().doneCount === r().childCount }}>
                              <span style={{ width: `${(100 * r().doneCount) / r().childCount}%` }} />
                            </span>
                            {r().doneCount}/{r().childCount}
                          </span>
                        </Show>
                        <RowMenu
                          onOpen={() => setCursor(entry().index)}
                          items={[
                            { label: 'Details', hint: 'Enter', run: () => setDetails({ kind: 'task', id: r().task.id }) },
                            { label: 'Schedule…', hint: 's', run: () => void schedule() },
                            { label: 'Delete', hint: 'dd', danger: true, run: () => remove(1) },
                          ]}
                        />
                      </>
                    )}
                  </Show>
                </div>
              )
            }}
          </Index>
          {/* after the rows, so .trow:nth-child(n) still counts rows */}
          <Show when={!draft()}>
            <AddRow
              label="Add task"
              hint="o"
              style={{ position: 'absolute', left: 0, right: 0, top: `${display().length * ROW_H}px` }}
              onAdd={() => startDraft(rows().length, 0, newPlacement(tree(), null, true, false))}
            />
          </Show>
        </div>
        <Show when={rows().length === 0 && !draft()}>
          <div class="empty">
            No tasks. Press <kbd>o</kbd> to add one.
          </div>
        </Show>
      </div>
    </div>
  )
}

