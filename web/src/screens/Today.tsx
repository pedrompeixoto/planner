// Today: "right now". What's on and next, habit check-ins, the day's tasks in one list, the rest of
// the day as a list. The hour grid (and drawing entries) lives on Agenda.

import { countInPeriod, mealId, MEAL_SLOTS, minutesLabel, streak, todayModel, toMinutes, type Instance } from '@planner/shared'
import { createEffect, createMemo, createSignal, For, on, Show, type JSX } from 'solid-js'
import { today } from '../core/clock'
import { data } from '../core/derived'
import { toggleInst } from '../ui/agenda-actions'
import { useCommands } from '../ui/commands'
import { createDayModel } from '../ui/day-model'
import { dots, formatLongDate } from '../ui/format'
import { toggleHabitLog } from '../ui/habit-actions'
import { InlineEdit } from '../ui/InlineEdit'
import { InstanceRow } from '../ui/instance-row'
import { useScreenKeys, type ListApi } from '../ui/list'
import { AddRow } from '../ui/RowMenu'
import { editor, setAgendaDate, setAgendaWeek, setDetails, setScreen } from '../ui/state'
import { nowMin } from './Agenda'
import { mealPlan, shopList, toggleCooked } from '../ui/meal-actions'
import { SLOT_LABEL } from '../ui/MealPanel'

/** One stop of the cursor, in screen order. */
type Stop = { kind: 'habit'; id: string } | { kind: 'entry'; inst: Instance }
const stopKey = (s: Stop) => (s.kind === 'habit' ? 'h:' + s.id : s.inst.key)

export function Today() {
  const toBuy = createMemo(() => shopList().toBuy)
  const meals = createMemo(() => {
    const plan = mealPlan()
    return MEAL_SLOTS.flatMap((s) => plan.get(mealId(today(), s)) ?? [])
  })
  const model = createDayModel(today)
  const t = createMemo(() => todayModel(model.view(), nowMin()))
  const [showDone, setShowDone] = createSignal(false)
  const [showEarlier, setShowEarlier] = createSignal(false)

  const stops = createMemo<Stop[]>(() => {
    const m = t()
    const entry = (inst: Instance): Stop => ({ kind: 'entry', inst })
    return [
      ...m.now.map(entry),
      ...(m.next ? [entry(m.next)] : []),
      ...data.habits().map((h): Stop => ({ kind: 'habit', id: h.id })),
      ...m.tasks.map((x) => entry(x.inst)),
      ...(showDone() ? m.doneTasks.map((x) => entry(x.inst)) : []),
      ...m.later.map(entry),
      ...(showEarlier() ? m.earlier.map(entry) : []),
    ]
  })

  // the cursor is a key, so it stays on its row when rows move between sections
  const [cursorKey, setCursorKey] = createSignal<string | null>(null)
  let last = 0
  const cursor = createMemo(() => {
    const k = cursorKey()
    const i = k === null ? -1 : stops().findIndex((s) => stopKey(s) === k)
    if (i >= 0) return (last = i)
    return (last = Math.max(0, Math.min(stops().length - 1, last)))
  })
  const cur = () => stops()[cursor()]
  const setCursor = (i: number) => {
    const s = stops()[i]
    if (!s) return
    last = i
    setCursorKey(stopKey(s))
    if (s.kind === 'entry') model.focusKey(s.inst.key)
  }
  const pick = (key: string) => {
    setCursorKey(key)
    if (!key.startsWith('h:')) model.focusKey(key)
  }
  const isCursor = (key: string) => !editingDraft() && stops()[cursor()] && stopKey(stops()[cursor()]!) === key
  // a new entry made with `o` gets the cursor once it exists
  createEffect(on(model.cursorKey, (k) => k && stops().some((s) => stopKey(s) === k) && setCursorKey(k)))

  /** runs a day-model action on the entry under the cursor */
  const onEntry = (fn: () => void) => () => {
    const s = cur()
    if (s?.kind !== 'entry') return
    model.focusKey(s.inst.key)
    fn()
  }

  const api: ListApi = {
    len: () => stops().length,
    cursor,
    setCursor,
    titleAt: (i) => {
      const s = stops()[i]
      return s?.kind === 'entry' ? s.inst.title : (data.habits().find((h) => h.id === s?.id)?.title ?? '')
    },
    toggle: (count) => {
      for (const s of stops().slice(cursor(), cursor() + count)) {
        if (s.kind === 'habit') toggleHabitLog(s.id, today())
        else toggleInst(s.inst)
      }
    },
    openBelow: () => model.openAt(null),
    openAbove: () => model.openAt(null),
    edit: (caret) => onEntry(() => model.api.edit?.(caret))(),
    details: onEntry(() => model.api.details?.()),
    remove: (count) => onEntry(() => model.api.remove?.(count))(),
    moveBy: (n) => onEntry(() => model.api.moveBy?.(n))(),
  }
  useScreenKeys('today', api, model.bindings.filter((b) => b.keys !== '<Tab>'))
  useCommands(model.commands)

  // keep the cursor's row in view
  let scroller!: HTMLDivElement
  createEffect(
    on(cursor, () => {
      const s = cur()
      if (s) scroller?.querySelector(`[data-stop="${CSS.escape(stopKey(s))}"]`)?.scrollIntoView({ block: 'nearest' })
    }),
  )

  const editingDraft = () => editor()?.key === 'draft' && !!model.draft()
  const tasksTotal = () => t().tasks.length + t().doneTasks.length

  const row = (inst: Instance, section: 'overdue' | 'carried' | 'tasks' | 'timed') => (
    <div data-stop={inst.key}>
      <InstanceRow
        inst={inst}
        section={section}
        cursor={!!isCursor(inst.key)}
        onClick={() => pick(inst.key)}
        onToggle={() => {
          pick(inst.key)
          toggleInst(inst)
        }}
        menu={[
          { label: 'Details', hint: 'Enter', run: () => setDetails({ kind: 'agenda', key: inst.key }) },
          { label: 'Delete', hint: 'dd', danger: true, run: () => api.remove?.(1) },
        ]}
      />
    </div>
  )

  return (
    <div class="today">
      <header class="screen-head">
        <h1>Today</h1>
        <span class="muted">{formatLongDate(today())}</span>
        <Show when={tasksTotal()}>
          <span class="muted">
            · {t().doneTasks.length} of {tasksTotal()} tasks done
          </span>
        </Show>
      </header>
      <div class="today-col" ref={scroller}>
        <Show when={t().now.length || t().next || t().earlier.length || t().later.length}>
          <div class="now-card">
            <For each={t().now}>
              {(i) => (
                <NowLine inst={i} label="now" cursor={!!isCursor(i.key)} onPick={() => pick(i.key)}>
                  ends in {minutesLabel(Math.max(0, endMin(i) - nowMin()))}
                </NowLine>
              )}
            </For>
            <Show when={t().next}>
              {(i) => (
                <NowLine inst={i()} label="next" cursor={!!isCursor(i().key)} onPick={() => pick(i().key)}>
                  in {minutesLabel(toMinutes(i().start!) - nowMin())}
                </NowLine>
              )}
            </Show>
            <Show when={!t().now.length && !t().next}>
              <div class="now-line-text muted">Nothing else scheduled today</div>
            </Show>
          </div>
        </Show>

        <Show when={data.habits().length}>
          <h3 class="section">Habits</h3>
          <div class="habit-chips">
            <For each={data.habits()}>
              {(h) => {
                const dates = () => data.habitDates().get(h.id) ?? new Set<string>()
                const n = () => countInPeriod(h.period, dates(), today())
                const s = () => streak(h, dates(), today())
                const logged = () => dates().has(today())
                return (
                  <button
                    class="habit-chip"
                    classList={{ logged: logged(), cursor: !!isCursor('h:' + h.id) }}
                    data-stop={'h:' + h.id}
                    title={logged() ? 'Logged today — click to undo' : 'Log for today'}
                    onClick={() => {
                      setCursorKey('h:' + h.id)
                      toggleHabitLog(h.id, today())
                    }}
                  >
                    <span class="chip-title">
                      <Show when={logged()}>
                        <span class="chip-check">✓</span>
                      </Show>
                      {h.title}
                    </span>
                    <span class="chip-progress" classList={{ met: n() >= h.target }}>
                      <span class="dots">{dots(n(), h.target)}</span>
                      <Show when={s() > 1}>
                        <span class="streak" title={`Target met ${s()} ${h.period}s in a row`}>
                          ↑{s()}
                        </span>
                      </Show>
                    </span>
                  </button>
                )
              }}
            </For>
          </div>
        </Show>
        <Show when={meals().length}>
          <h3 class="section">Meals</h3>
          <For each={meals()}>
            {(p) => (
              <div class="irow meal-today" classList={{ done: p.meal.cooked }}>
                <Show when={p.meal.kind === 'cook'} fallback={<span class="check-space" />}>
                  <span
                    class="check round"
                    classList={{ on: p.meal.cooked }}
                    title="Cooked: takes its ingredients out of what's at home"
                    onClick={() => void toggleCooked(p.meal.date, p.meal.slot)}
                  />
                </Show>
                <button class="meal-open" onClick={() => setDetails({ kind: 'meal', date: p.meal.date, slot: p.meal.slot })}>
                  <span class="muted">{SLOT_LABEL[p.meal.slot]}</span>
                  <span class="title">{p.title}</span>
                </button>
              </div>
            )}
          </For>
        </Show>
        <Show when={toBuy()}>
          <button class="link-row shop-link" onClick={() => setScreen('shop')} title="Shopping list (5)">
            🛒 {toBuy()} to buy →
          </button>
        </Show>

        <h3 class="section">Tasks</h3>
        <For each={t().tasks}>{(x) => row(x.inst, x.section)}</For>
        <Show when={editingDraft()}>
          <div class="irow cursor draft">
            <span class="check" />
            <InlineEdit editor={editor()!} />
          </div>
        </Show>
        <Show when={!editingDraft()}>
          <AddRow label="Add" hint="o" onAdd={() => model.openAt(null)} />
        </Show>
        <Show when={t().doneTasks.length}>
          <button class="fold-row" onClick={() => setShowDone(!showDone())}>
            {showDone() ? '▾' : '▸'} {t().doneTasks.length} done
          </button>
          <Show when={showDone()}>
            <For each={t().doneTasks}>{(x) => row(x.inst, x.section)}</For>
          </Show>
        </Show>

        <Show when={t().later.length || t().earlier.length}>
          <h3 class="section">Later today</h3>
          <For each={t().later}>{(i) => row(i, 'timed')}</For>
          <Show when={t().earlier.length}>
            <button class="fold-row" onClick={() => setShowEarlier(!showEarlier())}>
              {showEarlier() ? '▾' : '▸'} Earlier ({t().earlier.length})
            </button>
            <Show when={showEarlier()}>
              <For each={t().earlier}>{(i) => row(i, 'timed')}</For>
            </Show>
          </Show>
        </Show>

        <button
          class="link-row"
          onClick={() => {
            setAgendaDate(today())
            setAgendaWeek(false)
            setScreen('agenda')
          }}
        >
          Open in Agenda →
        </button>
      </div>
    </div>
  )
}

const endMin = (i: Instance) => (i.end ? toMinutes(i.end) : toMinutes(i.start!) + 60)

function NowLine(props: { inst: Instance; label: string; cursor: boolean; onPick: () => void; children: JSX.Element }) {
  return (
    <div
      class="now-line-row"
      classList={{ cursor: props.cursor, [props.label]: true }}
      data-stop={props.inst.key}
      onClick={props.onPick}
      onDblClick={() => setDetails({ kind: 'agenda', key: props.inst.key })}
    >
      <span class="now-label">{props.label}</span>
      <span class="time">
        {props.inst.start}
        <Show when={props.inst.end}>–{props.inst.end}</Show>
      </span>
      <span class="title">{props.inst.title}</span>
      <span class="now-when">{props.children}</span>
    </div>
  )
}
