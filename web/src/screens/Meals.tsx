// The meal plan: a row per day, a column per meal. From today to the end of the two planned weeks.

import { addDays, describeEmpty, emptyMeals, isLocalDate, mealId, MEAL_SLOTS, startOfWeek, weekday, type LocalDate, type MealSlot } from '@planner/shared'
import { createEffect, createMemo, createSignal, For, on, Show } from 'solid-js'
import { store } from '../core/app'
import { today } from '../core/clock'
import { formatShortDate, formatWeekRange } from '../ui/format'
import { useScreenKeys, type ListApi } from '../ui/list'
import { SLOT_LABEL } from '../ui/MealPanel'
import { clearMeal, generate, leftovers, mealPlan, nextMonday, notCooking, reroll, toggleCooked } from '../ui/meal-actions'
import { askText, flash, setDetails } from '../ui/state'

const WEEKS = 3

// kept while other screens are open
/** weeks away from now; at 0 the list starts today, not on Monday */
const [shift, setShift] = createSignal(0)
const [date, setDate] = createSignal<LocalDate>(today())
const [col, setCol] = createSignal(0)

export function Meals() {
  const plan = createMemo(mealPlan)
  const at = (d: LocalDate, s: MealSlot) => plan().get(mealId(d, s))
  /** today, or yesterday while something planned there isn't ticked */
  const first = () => {
    const y = addDays(today(), -1)
    return MEAL_SLOTS.some((s) => at(y, s)?.meal.kind === 'cook' && !at(y, s)!.meal.cooked) ? y : today()
  }
  const days = createMemo<LocalDate[]>(() => {
    const monday = addDays(startOfWeek(shift() ? today() : first()), shift() * 7)
    return Array.from({ length: WEEKS * 7 + (monday < startOfWeek(today()) && !shift() ? 7 : 0) }, (_, i) => addDays(monday, i)).filter((d) => shift() !== 0 || d >= first())
  })
  const weeks = createMemo(() => {
    const out: { monday: LocalDate; days: LocalDate[] }[] = []
    for (const d of days()) {
      const monday = startOfWeek(d)
      if (out[out.length - 1]?.monday !== monday) out.push({ monday, days: [] })
      out[out.length - 1]!.days.push(d)
    }
    return out
  })
  const cursor = createMemo(() => Math.max(0, days().indexOf(date())))
  const cur = () => ({ date: days()[cursor()]!, slot: MEAL_SLOTS[col()]! })

  /** What's missing in a week that has been planned. */
  const missing = (monday: LocalDate) => {
    const any = MEAL_SLOTS.some((s) => Array.from({ length: 7 }, (_, i) => at(addDays(monday, i), s)).some(Boolean))
    return any ? describeEmpty(emptyMeals(store.map('meal'), monday, 7, today())) : ''
  }

  async function askGenerate(replace: boolean) {
    const v = await askText(replace ? 'New random meals for two weeks from:' : 'Fill the empty meals for two weeks from:', nextMonday())
    if (v === null) return
    const d = v.trim()
    if (!isLocalDate(d)) return flash(`Not a date (YYYY-MM-DD): ${d}`, true)
    generate(d, replace)
  }
  async function askNotCooking() {
    const { date, slot } = cur()
    const had = at(date, slot)?.meal
    const note = await askText('Not cooking (note, optional):', had?.kind === 'out' ? had.note : '')
    if (note !== null) notCooking(date, slot, note.trim())
  }
  const open = (d: LocalDate, s: MealSlot) => {
    setDate(d)
    setCol(MEAL_SLOTS.indexOf(s))
    setDetails({ kind: 'meal', date: d, slot: s })
  }
  const moveWeek = (by: number) => {
    setShift(shift() + by)
    setDate(days()[0]!)
  }

  const api: ListApi = {
    len: () => days().length,
    cursor,
    setCursor: (i) => days()[i] && setDate(days()[i]!),
    titleAt: (i) => MEAL_SLOTS.map((s) => at(days()[i]!, s)?.title ?? '').join(' '),
    toggle: () => void toggleCooked(cur().date, cur().slot),
    details: () => open(cur().date, cur().slot),
    remove: () => clearMeal(cur().date, cur().slot),
  }
  useScreenKeys('meals', api, [
    { keys: 'h', desc: 'Previous meal', group: 'Meals', run: () => setCol(Math.max(0, col() - 1)) },
    { keys: 'l', desc: 'Next meal', group: 'Meals', run: () => setCol(Math.min(2, col() + 1)) },
    { keys: '<Left>', desc: 'Previous meal', run: () => setCol(Math.max(0, col() - 1)) },
    { keys: '<Right>', desc: 'Next meal', run: () => setCol(Math.min(2, col() + 1)) },
    { keys: 'H', desc: 'A week earlier', group: 'Meals', run: () => moveWeek(-1) },
    { keys: 'L', desc: 'A week later', group: 'Meals', run: () => moveWeek(1) },
    { keys: 't', desc: 'Back to today', group: 'Meals', run: () => (setShift(0), setDate(today())) },
    { keys: 'r', desc: 'Another random recipe', group: 'Meals', run: () => reroll(cur().date, cur().slot) },
    { keys: 'e', desc: 'Leftovers: eat a cooked meal again', group: 'Meals', run: () => leftovers(cur().date, cur().slot) },
    { keys: '-', desc: 'Not cooking (eating out, delivery)', group: 'Meals', run: () => void askNotCooking() },
    { keys: 'gn', desc: 'Generate: fill the empty meals', group: 'Meals', run: () => void askGenerate(false) },
    { keys: 'gr', desc: 'Regenerate: new random meals', group: 'Meals', run: () => void askGenerate(true) },
  ])

  let root!: HTMLDivElement
  createEffect(on([cursor, col], () => root?.querySelector('.meal-cell.cursor')?.scrollIntoView({ block: 'nearest' })))

  return (
    <div class="today-col meals" ref={root}>
      <header class="screen-head">
        <h1>Meals</h1>
        <div class="head-nav">
          <button class="ghost" onClick={() => moveWeek(-1)} title="A week earlier (H)">
            ‹
          </button>
          <button class="ghost" onClick={() => moveWeek(1)} title="A week later (L)">
            ›
          </button>
          <button onClick={() => void askGenerate(false)} title="Fill the empty meals of two weeks (gn)">
            Generate
          </button>
          <button class="ghost" onClick={() => void askGenerate(true)} title="New random meals; keeps the ones you chose and your marks (gr)">
            Regenerate
          </button>
        </div>
      </header>
      <div class="meal-row meal-head">
        <span />
        <For each={MEAL_SLOTS}>{(s) => <span>{SLOT_LABEL[s]}</span>}</For>
      </div>
      <For each={weeks()}>
        {(w) => (
          <>
            <h3 class="section">
              {w.monday === startOfWeek(today()) ? 'This week' : formatWeekRange(w.monday, addDays(w.monday, 6))}
              <Show when={missing(w.monday)}>{(m) => <span class="meal-missing">{m()}: add more recipes</span>}</Show>
            </h3>
            <For each={w.days}>
              {(d) => (
                <div class="meal-row" classList={{ today: d === today(), past: d < today(), weekend: weekday(d) > 5 }}>
                  <span class="meal-day">{formatShortDate(d)}</span>
                  <For each={MEAL_SLOTS}>
                    {(s) => (
                      <button
                        class="meal-cell"
                        classList={{
                          cursor: cur().date === d && cur().slot === s,
                          empty: !at(d, s),
                          cooked: !!at(d, s)?.meal.cooked,
                          aside: at(d, s)?.meal.kind === 'leftovers' || at(d, s)?.meal.kind === 'out',
                        }}
                        title={at(d, s)?.title}
                        onClick={() => open(d, s)}
                      >
                        <Show when={at(d, s)?.meal.kind === 'cook' && (d <= today() || at(d, s)!.meal.cooked)}>
                          <span
                            class="check round"
                            classList={{ on: at(d, s)!.meal.cooked }}
                            title="Cooked (x)"
                            onClick={(e) => {
                              e.stopPropagation()
                              void toggleCooked(d, s)
                            }}
                          />
                        </Show>
                        <span class="title">{at(d, s)?.title ?? '—'}</span>
                        <Show when={(at(d, s)?.doses ?? 0) > 1}>
                          <span class="meal-doses">{at(d, s)!.doses} doses</span>
                        </Show>
                      </button>
                    )}
                  </For>
                </div>
              )}
            </For>
          </>
        )}
      </For>
    </div>
  )
}
