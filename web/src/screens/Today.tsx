import { countInPeriod, streak } from '@planner/shared'
import { For, Show } from 'solid-js'
import { today } from '../core/clock'
import { data } from '../core/derived'
import { useCommands } from '../ui/commands'
import { createDayModel } from '../ui/day-model'
import { dots, formatLongDate } from '../ui/format'
import { useScreenKeys } from '../ui/list'
import { setScreen } from '../ui/state'
import { DayPanes } from './Agenda'

export function Today() {
  const model = createDayModel(today)
  useScreenKeys('today', model.api, model.bindings)
  useCommands(model.commands)

  const done = () => model.view().dayTasks.filter((i) => i.done).length + model.view().timed.filter((i) => i.done).length
  const total = () => model.entries().length

  return (
    <div class="today">
      <header class="screen-head">
        <h1>Today</h1>
        <span class="muted">{formatLongDate(today())}</span>
        <Show when={total()}>
          <span class="muted">
            · {done()}/{total()} done
          </span>
        </Show>
      </header>
      <div class="today-body">
        <DayPanes model={model} stacked />
        <aside class="habit-summary" onClick={() => setScreen('habits')}>
          <h3 class="section">Habits this week</h3>
          <For each={data.habits()} fallback={<div class="muted small">No habits yet. Try :habit Gym 3/w</div>}>
            {(h) => {
              const dates = () => data.habitDates().get(h.id) ?? new Set<string>()
              const n = () => countInPeriod(h.period, dates(), today())
              const s = () => streak(h, dates(), today())
              return (
                <div class="habit-line" classList={{ met: n() >= h.target }}>
                  <span class="title">{h.title}</span>
                  <span class="dots">{dots(n(), h.target)}</span>
                  <span class="count">
                    {n()}/{h.target}
                    {h.period === 'month' ? '/mo' : ''}
                  </span>
                  <Show when={s() > 1}>
                    <span class="streak" title={`Target met ${s()} ${h.period}s in a row`}>
                      ↑{s()}
                    </span>
                  </Show>
                </div>
              )
            }}
          </For>
        </aside>
      </div>
    </div>
  )
}
