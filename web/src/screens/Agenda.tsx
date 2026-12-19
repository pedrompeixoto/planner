import { addDays, dayView, fromMinutes, startOfWeek, toMinutes, type Instance } from '@planner/shared'
import { createEffect, createMemo, createSignal, For, Index, on, onCleanup, Show, untrack } from 'solid-js'
import { today } from '../core/clock'
import { data } from '../core/derived'
import { setting } from '../core/settings'
import { useCommands } from '../ui/commands'
import { createDayModel, gridRange, lanes, type DayModel, type Entry } from '../ui/day-model'
import { startDrag } from '../ui/drag'
import { startGridDrag, startTaskDrag, startWeekDrag } from '../ui/drag-agenda'
import { formatLongDate, formatShortDate, formatWeekRange, weekdayName } from '../ui/format'
import { InlineEdit } from '../ui/InlineEdit'
import { InstanceRow } from '../ui/instance-row'
import { AddRow } from '../ui/RowMenu'
import { useScreenKeys } from '../ui/list'
import { agendaDate, agendaWeek, editor, setAgendaDate, setAgendaWeek } from '../ui/state'
import { toggleInst } from '../ui/agenda-actions'
import { formatReminder } from '../domain/quickadd'

export const PX_PER_HOUR = 48

const [nowMin, setNowMin] = createSignal(0)
function tickNow() {
  const d = new Date()
  setNowMin(d.getHours() * 60 + d.getMinutes())
}
tickNow()
setInterval(tickNow, 30_000)
export { nowMin }

export function Agenda() {
  const model = createDayModel(agendaDate, setAgendaDate)
  const go = (n: number) => setAgendaDate(addDays(agendaDate(), n))

  useScreenKeys('agenda', model.api, [
    ...model.bindings,
    { keys: 'h', desc: 'Previous day', group: 'Agenda', run: (c) => go(-(c ?? 1)) },
    { keys: 'l', desc: 'Next day', group: 'Agenda', run: (c) => go(c ?? 1) },
    { keys: '<Left>', desc: 'Previous day', run: (c) => go(-(c ?? 1)) },
    { keys: '<Right>', desc: 'Next day', run: (c) => go(c ?? 1) },
    { keys: 'H', desc: 'Previous week', group: 'Agenda', run: (c) => go(-7 * (c ?? 1)) },
    { keys: 'L', desc: 'Next week', group: 'Agenda', run: (c) => go(7 * (c ?? 1)) },
    { keys: 't', desc: 'Jump to today', group: 'Agenda', run: () => setAgendaDate(today()) },
    { keys: 'v', desc: 'Day / week view', group: 'Agenda', run: () => setAgendaWeek(!agendaWeek()) },
  ])
  useCommands(model.commands)

  return (
    <div class="agenda">
      <header class="screen-head">
        <Show
          when={agendaWeek()}
          fallback={
            <>
              <h1>{formatLongDate(agendaDate())}</h1>
              <Show when={agendaDate() === today()}>
                <span class="pill accent">today</span>
              </Show>
            </>
          }
        >
          <h1>{formatWeekRange(startOfWeek(agendaDate()), addDays(startOfWeek(agendaDate()), 6))}</h1>
          <Show when={startOfWeek(agendaDate()) === startOfWeek(today())}>
            <span class="pill accent">this week</span>
          </Show>
        </Show>
        <span class="head-nav">
          <button class="ghost" onClick={() => go(agendaWeek() ? -7 : -1)} title="h / H">
            ◀
          </button>
          <button class="ghost" onClick={() => setAgendaDate(today())} title="t">
            Today
          </button>
          <button class="ghost" onClick={() => go(agendaWeek() ? 7 : 1)} title="l / L">
            ▶
          </button>
          <span class="segmented" title="v">
            <button classList={{ on: !agendaWeek() }} onClick={() => setAgendaWeek(false)}>
              Day
            </button>
            <button classList={{ on: agendaWeek() }} onClick={() => setAgendaWeek(true)}>
              Week
            </button>
          </span>
        </span>
      </header>
      <Show when={agendaWeek()} fallback={<DayPanes model={model} />}>
        <WeekView model={model} />
      </Show>
    </div>
  )
}

/** Hour grid + day task list for one day. */
export function DayPanes(props: { model: DayModel }) {
  const m = props.model
  const date = agendaDate
  const range = createMemo(() => gridRange(m.view().timed, setting('dayStartHour'), setting('dayEndHour')))
  const hours = createMemo(() => {
    const [s, e] = range()
    return Array.from({ length: e - s }, (_, k) => s + k)
  })
  const laneMap = createMemo(() => lanes(m.view().timed))
  const cursorEntry = () => m.entries()[m.cursor()]
  let gridScroller!: HTMLDivElement
  let tasksPane!: HTMLDivElement

  const refs = { gridScroller: () => gridScroller, tasksPane: () => tasksPane, range, canChangeDay: true }
  const top = (min: number) => ((min - range()[0] * 60) * PX_PER_HOUR) / 60

  // keep the cursor's block in view; on open, scroll to the current hour
  createEffect(
    on(cursorEntry, (e) => {
      if (!e || e.section !== 'timed' || !e.inst.start || !gridScroller) return
      const y = top(toMinutes(e.inst.start))
      const st = gridScroller.scrollTop
      const h = gridScroller.clientHeight
      if (y < st + 8 || y > st + h - 40) gridScroller.scrollTop = Math.max(0, y - h / 3)
    }),
  )
  // opening a day: today at the current hour (a third of the way down), other days at their first entry
  createEffect(
    on(date, (d) => {
      if (!gridScroller) return
      const first = m.view().timed[0]?.start
      const y = d === today() ? top(untrack(nowMin)) - gridScroller.clientHeight / 3 : first ? top(toMinutes(first)) - PX_PER_HOUR : 0
      gridScroller.scrollTop = Math.max(0, y)
    }),
  )

  const tasksSections = createMemo(() => {
    const es = m.entries()
    const gc = m.gridCount()
    return {
      overdue: es.map((e, i) => ({ e, i })).filter((x) => x.e.section === 'overdue'),
      carried: es.map((e, i) => ({ e, i })).filter((x) => x.e.section === 'carried'),
      tasks: es.map((e, i) => ({ e, i })).filter((x) => x.e.section === 'tasks'),
      gc,
    }
  })
  const editingDraft = () => editor()?.key === 'draft' && m.draft()

  // drag on empty grid: draw the new entry's box, 15 min steps; near the pane's top or
  // bottom it scrolls (the drag engine), and the box stays within the grid's hours
  const [ghost, setGhost] = createSignal<{ from: number; to: number } | null>(null)
  let drew = false
  let pressedBlock = false
  function drawBox(ev: PointerEvent) {
    pressedBlock = !!(ev.target as Element).closest('.block')
    if (ev.button !== 0 || pressedBlock) return
    const grid = ev.currentTarget as HTMLElement
    const [h0, h1] = range()
    const minuteAt = (y: number) => {
      const pr = gridScroller.getBoundingClientRect()
      const inView = Math.max(pr.top, Math.min(pr.bottom, y))
      const m0 = h0 * 60 + ((inView - grid.getBoundingClientRect().top) / PX_PER_HOUR) * 60
      return Math.max(h0 * 60, Math.min(h1 * 60, m0))
    }
    const anchor = Math.floor(minuteAt(ev.clientY) / 15) * 15
    drew = false
    startDrag(ev, {
      scrollers: [gridScroller],
      move: (mv) => {
        const at = Math.round(minuteAt(mv.y) / 15) * 15
        setGhost(at >= anchor ? { from: anchor, to: Math.min(h1 * 60, Math.max(at, anchor + 15)) } : { from: at, to: anchor + 15 })
      },
      drop: () => {
        const g = ghost()
        setGhost(null)
        if (!g) return
        // the click that follows this release is not a click on the grid
        drew = true
        setTimeout(() => (drew = false), 0)
        m.openAt(g.from, g.to)
      },
      cancel: () => setGhost(null),
    })
  }
  /** the box being drawn, or the entry being typed after a draw or a click */
  const box = (): { from: number; to: number; title: string } | null => {
    const g = ghost()
    return g ? { ...g, title: '' } : m.draftSlot()
  }

  const taskRow = (x: { e: Entry; i: number }) => (
    <InstanceRow
      inst={x.e.inst}
      section={x.e.section}
      cursor={m.cursor() === x.i && !editingDraft()}
      onClick={() => m.setCursor(x.i)}
      onToggle={() => {
        m.setCursor(x.i)
        toggleInst(x.e.inst)
      }}
      onPointerDown={(ev) => {
        m.setCursor(x.i)
        startTaskDrag(ev, x.e, date, refs)
      }}
      menu={[
        { label: 'Details', hint: 'Enter', run: () => m.api.details?.() },
        { label: 'Delete', hint: 'dd', danger: true, run: () => m.api.remove?.(1) },
      ]}
    />
  )

  return (
    <div class="day-panes">
      <div class="grid-pane" ref={gridScroller} classList={{ focused: m.pane() === 'grid' }}>
        <div
          class="grid"
          style={{ height: `${hours().length * PX_PER_HOUR}px` }}
          onClick={(ev) => {
            // empty grid only: blocks handle their own clicks; a drawn box already opened its draft.
            // A press that started on a block can end on empty grid when selecting it scrolls the grid.
            if ((ev.target as Element).closest('.block') || drew || pressedBlock) return
            const y = ev.clientY - ev.currentTarget.getBoundingClientRect().top
            m.openAt(range()[0] * 60 + Math.floor((y / PX_PER_HOUR) * 2) * 30)
          }}
          onPointerDown={(ev) => drawBox(ev)}
        >
          <Show when={box()}>
            {(g) => (
              <div class="block ghost" style={{ top: `${top(g().from)}px`, height: `${Math.max(18, top(g().to) - top(g().from) - 2)}px` }}>
                <span class="time">
                  {fromMinutes(g().from)}–{fromMinutes(Math.min(g().to, 24 * 60 - 1))}
                </span>
                <Show when={g().title}>
                  <span class="block-title">{g().title}</span>
                </Show>
              </div>
            )}
          </Show>
          <Index each={hours()}>
            {(h, k) => (
              <div class="hour" style={{ top: `${k * PX_PER_HOUR}px` }}>
                <span class="hour-label">{String(h()).padStart(2, '0')}:00</span>
              </div>
            )}
          </Index>
          <Show when={date() === today()}>
            <div class="now-line" style={{ top: `${top(nowMin())}px` }} />
          </Show>
          <For each={m.view().timed}>
            {(inst) => <Block inst={inst} model={m} top={top} lane={laneMap().get(inst.key)} date={date} refs={refs} />}
          </For>
        </div>
      </div>
      <div
        class="tasks-pane"
        ref={tasksPane}
        classList={{ focused: m.pane() === 'tasks' }}
        onClick={(ev) => {
          // empty space below the rows: a new day task
          if ((ev.target as Element).closest('.irow, .section, button, a, input, textarea')) return
          if (editor()?.key === 'draft') return
          m.openAt(null)
        }}
      >
        <Show when={tasksSections().overdue.length}>
          <h3 class="section danger-text">Overdue</h3>
          <For each={tasksSections().overdue}>{taskRow}</For>
        </Show>
        <Show when={tasksSections().carried.length}>
          <h3 class="section">Carried over</h3>
          <For each={tasksSections().carried}>{taskRow}</For>
        </Show>
        <h3 class="section">Day tasks</h3>
        <div class="day-tasks">
          <For each={tasksSections().tasks}>
            {(x, k) => (
              <>
                <Show when={editingDraft() && m.draft()!.at === k()}>
                  <DraftRow />
                </Show>
                {taskRow(x)}
              </>
            )}
          </For>
          <Show when={editingDraft() && m.draft()!.at >= tasksSections().tasks.length}>
            <DraftRow />
          </Show>
          <Show when={!editingDraft()}>
            <AddRow label="Add task" hint="o" onAdd={() => m.openAt(null)} />
          </Show>
        </div>
        <Show when={m.entries().length === 0 && !editingDraft()}>
          <div class="empty">
            Nothing planned. <kbd>o</kbd> adds an entry: <code>Dentist</code>, <code>14:00 Call</code>,{' '}
            <code>9-10:30 Gym *mon,wed</code>
          </div>
        </Show>
      </div>
    </div>
  )
}

function DraftRow() {
  return (
    <div class="irow cursor draft">
      <span class="check" />
      <InlineEdit editor={editor()!} />
    </div>
  )
}

function Block(props: {
  inst: Instance
  model: DayModel
  top: (min: number) => number
  lane: { lane: number; of: number } | undefined
  date: () => string
  refs: Parameters<typeof startGridDrag>[2]
}) {
  const i = () => props.inst
  const s = () => toMinutes(i().start!)
  const e = () => (i().end ? toMinutes(i().end!) : s() + 60)
  const index = () => props.model.entries().findIndex((x) => x.inst.key === i().key)
  const isCursor = () => props.model.cursor() === index() && !(editor()?.key === 'draft')
  const isNext = () => props.date() === today() && s() <= nowMin() + 0 && e() > nowMin()
  const editing = () => editor()?.key === i().key
  const lane = () => props.lane ?? { lane: 0, of: 1 }
  return (
    <div
      class="block"
      classList={{ cursor: isCursor(), done: i().done, current: isNext(), short: e() - s() < 45, tiny: e() - s() < 30 }}
      data-key={i().key}
      style={{
        top: `${props.top(s())}px`,
        height: `${Math.max(18, ((e() - s()) * PX_PER_HOUR) / 60 - 2)}px`,
        left: `calc(56px + (100% - 60px) * ${lane().lane / lane().of})`,
        width: `calc((100% - 60px) / ${lane().of} - 4px)`,
      }}
      onPointerDown={(ev) => {
        props.model.setCursor(index())
        startGridDrag(ev, i(), props.refs, props.date, (ev.target as HTMLElement).classList.contains('resize'))
      }}
    >
      <div class="block-head">
        <span class="time">
          {i().start}–{i().end}
        </span>
        <Show when={i().item.repeat}>
          <span class="icon">↻</span>
        </Show>
        <Show when={data.reminders().get(i().item.id)?.[0]}>
          {(r) => <span class="icon mono">@{formatReminder(r())}</span>}
        </Show>
      </div>
      <Show when={editing()} fallback={<div class="block-title">{i().title}</div>}>
        <InlineEdit editor={editor()!} />
      </Show>
      <div class="resize" />
    </div>
  )
}

function WeekView(props: { model: DayModel }) {
  const days = createMemo(() => {
    const mon = startOfWeek(agendaDate())
    return Array.from({ length: 7 }, (_, k) => addDays(mon, k))
  })
  const views = createMemo(() =>
    days().map((d) => {
      const v = dayView(d, today(), data.agenda(), data.occurrences())
      const tag = (section: Entry['section']) => (inst: Instance) => ({ inst, section })
      return {
        date: d,
        items: [...v.timed.map(tag('timed')), ...v.overdue.map(tag('overdue')), ...v.carried.map(tag('carried')), ...v.dayTasks.map(tag('tasks'))],
      }
    }),
  )
  let container!: HTMLDivElement
  return (
    <div class="week" ref={container}>
      <For each={views()}>
        {(col) => {
          const selected = () => col.date === agendaDate()
          return (
            <div
              class="week-col"
              classList={{ selected: selected(), today: col.date === today() }}
              data-date={col.date}
              onClick={(ev) => {
                // empty part of a day: a new day task there
                if ((ev.target as Element).closest('.witem, .week-head')) return
                setAgendaDate(col.date)
                props.model.openAt(null)
              }}
            >
              <div class="week-head" onClick={() => setAgendaDate(col.date)} onDblClick={() => setAgendaWeek(false)}>
                <span>{weekdayName(col.date)}</span>
                <span class="muted">{formatShortDate(col.date).split(' ').slice(1).join(' ')}</span>
              </div>
              <Show
                when={selected()}
                fallback={
                  <For each={col.items}>
                    {({ inst, section }, k) => (
                      <div
                        class="witem"
                        classList={{ done: inst.done, 'first-task': section !== 'timed' && k() > 0 && col.items[k() - 1]!.section === 'timed' }}
                        onPointerDown={(ev) => startWeekDrag(ev, inst, col.date, container)}
                        onClick={() => {
                          setAgendaDate(col.date)
                          props.model.focusKey(inst.key)
                        }}
                      >
                        <Show when={inst.start}>
                          <span class="time">{inst.start}</span>
                        </Show>
                        <span class="title">{inst.title}</span>
                        <WeekBadge inst={inst} section={section} />
                      </div>
                    )}
                  </For>
                }
              >
                <For each={props.model.entries()}>
                  {(e, k) => (
                    <div
                      class="witem"
                      classList={{
                        done: e.inst.done,
                        cursor: props.model.cursor() === k(),
                        'first-task': e.section !== 'timed' && k() > 0 && k() === props.model.gridCount(),
                      }}
                      onPointerDown={(ev) => {
                        props.model.setCursor(k())
                        startWeekDrag(ev, e.inst, col.date, container)
                      }}
                    >
                      <Show when={e.inst.start}>
                        <span class="time">{e.inst.start}</span>
                      </Show>
                      <Show when={editor()?.key === e.inst.key} fallback={<span class="title">{e.inst.title}</span>}>
                        <InlineEdit editor={editor()!} />
                      </Show>
                      <WeekBadge inst={e.inst} section={e.section} />
                    </div>
                  )}
                </For>
                <Show when={editor()?.key === 'draft' && props.model.draft()}>
                  <div class="witem cursor">
                    <InlineEdit editor={editor()!} />
                  </div>
                </Show>
              </Show>
            </div>
          )
        }}
      </For>
    </div>
  )
}


/** Week columns keep the day view's tags: overdue, and where a carried task came from. */
function WeekBadge(props: { inst: Instance; section: Entry['section'] }) {
  return (
    <>
      <Show when={props.section === 'overdue'}>
        <span class="badge danger">overdue</span>
      </Show>
      <Show when={props.section === 'carried' && props.inst.date < today()}>
        <span class="badge muted">from {formatShortDate(props.inst.date).split(' ').slice(1).join(' ')}</span>
      </Show>
    </>
  )
}
