import {
  addDays,
  countInPeriod,
  keyBetween,
  startOfWeek,
  streak,
  weekday,
  type Habit,
} from '@planner/shared'
import { createMemo, createSignal, For, Index, Show } from 'solid-js'
import { store } from '../core/app'
import { today } from '../core/clock'
import { data } from '../core/derived'
import { dots, formatShortDate, weekdayName } from '../ui/format'
import { InlineEdit } from '../ui/InlineEdit'
import { useScreenKeys, type ListApi } from '../ui/list'
import { setting } from '../core/settings'
import { deleteHabitText } from '../ui/delete-text'
import { askConfirm, editor, flash, setEditor, setLine, setShowArchivedHabits, showArchivedHabits } from '../ui/state'
import { runCommand } from '../ui/commands'
import { AddRow } from '../ui/RowMenu'
import { toggleHabitLog } from '../ui/habit-actions'

export function Habits() {
  const [day, setDay] = createSignal(today())
  const week = createMemo(() => {
    const mon = startOfWeek(day())
    return Array.from({ length: 7 }, (_, k) => addDays(mon, k))
  })
  const habits = () => data.habits()
  const archived = createMemo(() => store.live('habit').filter((h) => h.archived))
  const [cursorId, setCursorId] = createSignal<string | null>(null)
  const cursor = createMemo(() => Math.max(0, habits().findIndex((h) => h.id === cursorId())))
  const cur = (): Habit | undefined => habits()[cursor()]

  const toggleLog = (h: Habit, date: string) => toggleHabitLog(h.id, date)

  function move(by: number) {
    const hs = habits()
    const i = cursor()
    const j = Math.max(0, Math.min(hs.length - 1, i + by))
    if (j === i || !hs[i]) return
    const rest = hs.filter((_, k) => k !== i)
    const a = j > 0 ? rest[j - 1]!.sortKey : null
    const b = j < rest.length ? rest[j]!.sortKey : null
    store.commit([{ ...hs[i]!, sortKey: a !== null && b !== null && a >= b ? keyBetween(a, null) : keyBetween(a, b) }], 'reorder')
  }

  const api: ListApi = {
    len: () => habits().length,
    cursor,
    setCursor: (i) => habits()[i] && setCursorId(habits()[i]!.id),
    titleAt: (i) => habits()[i]?.title ?? '',
    toggle: () => cur() && toggleLog(cur()!, day()),
    edit: (caret) => {
      const h = cur()
      if (!h) return
      setEditor({
        key: h.id,
        text: h.title,
        caret,
        save: (t) => {
          const title = t.trim()
          const x = store.peek('habit', h.id)
          if (x && title && title !== x.title) store.commit([{ ...x, title }], 'rename')
        },
      })
    },
    remove: async () => {
      const h = cur()
      if (!h) return
      if (setting('confirmDelete')) {
        const logs = [...store.map('habitLog').values()].filter((l) => l.habitId === h.id && !l.deleted).length
        if (!(await askConfirm(deleteHabitText(h.title, logs)))) return
      }
      store.commit([{ ...h, deleted: true }], 'delete habit')
      flash(`Deleted ${h.title} (u to undo)`)
    },
    moveBy: move,
    openBelow: () => flash('New habit: :habit Gym 3/w'),
    openAbove: () => flash('New habit: :habit Gym 3/w'),
  }

  const shift = (n: number) => setDay(addDays(day(), n))
  useScreenKeys('habits', api, [
    { keys: 'h', desc: 'Previous day column', group: 'Habits', run: (c) => shift(-(c ?? 1)) },
    { keys: 'l', desc: 'Next day column', group: 'Habits', run: (c) => shift(c ?? 1) },
    { keys: '<Left>', desc: 'Previous day', run: (c) => shift(-(c ?? 1)) },
    { keys: '<Right>', desc: 'Next day', run: (c) => shift(c ?? 1) },
    { keys: 'H', desc: 'Previous week', group: 'Habits', run: (c) => shift(-7 * (c ?? 1)) },
    { keys: 'L', desc: 'Next week', group: 'Habits', run: (c) => shift(7 * (c ?? 1)) },
    { keys: 't', desc: 'Back to today', group: 'Habits', run: () => setDay(today()) },
    {
      keys: 'T',
      desc: 'Change target (e.g. 4/w)',
      group: 'Habits',
      run: () => {
        const h = cur()
        if (!h) return
        setEditor({
          key: h.id + ':target',
          text: `${h.target}/${h.period === 'week' ? 'w' : 'm'}`,
          caret: 'all',
          save: (t) => {
            const m = /^(\d+)\s*\/\s*([wm])$/i.exec(t.trim())
            if (!m) return flash('Target like 3/w or 10/m', true)
            store.commit([{ ...h, target: Math.max(1, +m[1]!), period: m[2]!.toLowerCase() === 'w' ? 'week' : 'month' }], 'target')
          },
        })
      },
    },
  ])

  return (
    <div class="habits">
      <header class="screen-head">
        <h1>Habits</h1>
        <span class="muted">Week of {formatShortDate(week()[0]!)}</span>
      </header>
      <div class="habit-grid" style={{ '--cols': 7 }}>
        <div class="hg-head">
          <span />
          <Index each={week()}>
            {(d) => (
              <span classList={{ 'hg-day': true, selected: d() === day(), today: d() === today() }} onClick={() => setDay(d())}>
                {weekdayName(d())}
                <small>{d().slice(8)}</small>
              </span>
            )}
          </Index>
          <span>Progress</span>
        </div>
        <For
          each={habits()}
          fallback={
            <div class="empty">
              No habits yet. Type <code>:habit Gym 3/w</code> or <code>:habit Read 10/m</code> to add one; <kbd>x</kbd> logs the
              selected day.
            </div>
          }
        >
          {(h, k) => {
            const dates = () => data.habitDates().get(h.id) ?? new Set<string>()
            const n = () => countInPeriod(h.period, dates(), day())
            return (
              <div class="hg-row" classList={{ cursor: k() === cursor(), met: n() >= h.target }} onClick={() => setCursorId(h.id)}>
                <span class="title">
                  <Show when={editor()?.key === h.id} fallback={h.title}>
                    <InlineEdit editor={editor()!} />
                  </Show>
                </span>
                <Index each={week()}>
                  {(d) => (
                    <span
                      class="cell"
                      classList={{
                        on: dates().has(d()),
                        selected: d() === day() && k() === cursor(),
                        future: d() > today(),
                        weekend: weekday(d()) > 5,
                      }}
                      onClick={(e) => {
                        e.stopPropagation()
                        setCursorId(h.id)
                        setDay(d())
                        toggleLog(h, d())
                      }}
                    >
                      {dates().has(d()) ? '●' : '○'}
                    </span>
                  )}
                </Index>
                <span class="progress-cell">
                  <Show
                    when={editor()?.key === h.id + ':target'}
                    fallback={
                      <>
                        <Show when={h.target <= 10}>
                          <span class="dots">{dots(n(), h.target)}</span>{' '}
                        </Show>
                        {n()}/{h.target} this {h.period}
                        <Show when={streak(h, dates(), today()) > 1}>
                          <span class="streak" title={`Target met ${streak(h, dates(), today())} ${h.period}s in a row`}>
                            {' '}↑{streak(h, dates(), today())}
                          </span>
                        </Show>
                      </>
                    }
                  >
                    <InlineEdit editor={editor()!} />
                  </Show>
                </span>
              </div>
            )
          }}
        </For>
        <AddRow label="New habit" hint=":habit" onAdd={newHabit} />
        <Show when={archived().length}>
          <button class="fold-row" onClick={() => setShowArchivedHabits(!showArchivedHabits())}>
            {showArchivedHabits() ? 'Hide archived' : `Show archived (${archived().length})`}
          </button>
          <Show when={showArchivedHabits()}>
            <For each={archived()}>
              {(h) => (
                <div class="hg-row archived">
                  <span class="title">{h.title}</span>
                  <span class="muted small">
                    {h.target}/{h.period}
                  </span>
                  <button class="head-link" onClick={() => store.commit([{ ...h, archived: false }], 'unarchived')}>
                    Unarchive
                  </button>
                </div>
              )}
            </For>
          </Show>
        </Show>
      </div>
    </div>
  )
}

/** Opens the command line at `:habit ` (e.g. "Gym 3/w"), for the mouse. */
function newHabit() {
  setLine({ kind: 'command', label: '', initial: 'habit ', done: (v) => v !== null && runCommand(v) })
}
