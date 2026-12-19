// One meal (Enter on Meals): what to cook and how, and everything you can change it to.

import { mealId, MEAL_SLOTS, normalizeShopName, parseIngredients, scaleQuantity, type LocalDate, type MealSlot, type Recipe } from '@planner/shared'
import { createMemo, createSignal, For, onMount, Show } from 'solid-js'
import { store } from '../core/app'
import { formatShortDate } from './format'
import { clearMeal, cookMeal, leftovers, mealPlan, notCooking, reroll, toggleCooked } from './meal-actions'
import { panelKeys } from './panel'
import { setDetails } from './state'

export const SLOT_LABEL: Record<MealSlot, string> = { breakfast: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner' }
export const slotNames = (slots: MealSlot[]) => MEAL_SLOTS.filter((s) => slots.includes(s)).map((s) => SLOT_LABEL[s]).join(', ')

export function MealPanel(props: { date: LocalDate; slot: MealSlot }) {
  const planned = createMemo(() => mealPlan().get(mealId(props.date, props.slot)))
  const kind = () => planned()?.meal.kind
  const [query, setQuery] = createSignal('')
  const close = () => setDetails(null)
  let search!: HTMLInputElement
  onMount(() => search.focus())

  /** recipes that suit this meal first, then the others */
  const choices = createMemo(() => {
    const q = normalizeShopName(query())
    const suits = (r: Recipe) => (r.slots.includes(props.slot) ? 0 : 1)
    return store
      .live('recipe')
      .filter((r) => normalizeShopName(r.title).includes(q))
      .sort((a, b) => suits(a) - suits(b) || a.title.localeCompare(b.title))
  })
  const choose = (r: Recipe) => {
    cookMeal(props.date, props.slot, r)
    close()
  }
  const cooking = () => (kind() === 'cook' ? planned()!.recipe : undefined)

  return (
    <div class="panel meal-panel" onKeyDown={panelKeys(close)}>
      <div class="panel-head">
        <span class="muted">
          {SLOT_LABEL[props.slot]} · {formatShortDate(props.date)}
        </span>
        <button class="ghost" onClick={close}>
          Done <kbd>Esc</kbd>
        </button>
      </div>
      <h2 class="meal-title">
        {planned()?.title ?? 'Nothing planned'}
        <Show when={(planned()?.doses ?? 0) > 1}>
          <span class="muted"> · {planned()!.doses} doses</span>
        </Show>
      </h2>
      <Show when={kind() === 'cook'}>
        <label class="check-label">
          <input type="checkbox" checked={planned()!.meal.cooked} onChange={() => toggleCooked(props.date, props.slot)} />
          Cooked: take its ingredients out of what's at home
        </label>
      </Show>
      <div class="row meal-buttons">
        <button onClick={() => reroll(props.date, props.slot)}>Random</button>
        <button classList={{ active: kind() === 'leftovers' }} onClick={() => leftovers(props.date, props.slot)}>
          Leftovers
        </button>
        <button classList={{ active: kind() === 'out' }} onClick={() => notCooking(props.date, props.slot, '')}>
          Not cooking
        </button>
        <Show when={planned()}>
          <button class="ghost" onClick={() => clearMeal(props.date, props.slot)}>
            Empty
          </button>
        </Show>
      </div>
      <Show when={kind() === 'out'}>
        <label>
          Note
          <input
            value={planned()!.meal.note}
            placeholder="e.g. Pizza, dinner at Ana's"
            onChange={(e) => notCooking(props.date, props.slot, e.currentTarget.value.trim())}
          />
        </label>
      </Show>
      <Show when={kind() === 'leftovers' && !planned()!.source}>
        <p class="muted small">Nothing cooked before this meal yet.</p>
      </Show>
      <Show when={cooking()}>
        {(r) => (
          <div class="recipe-view">
            <ul>
              <For each={parseIngredients(r().ingredients)}>
                {(g) => (
                  <li>
                    {g.title} <span class="muted">{scaleQuantity(g.quantity, planned()?.doses ?? 1)}</span>
                  </li>
                )}
              </For>
            </ul>
            <Show when={r().steps}>
              <p class="steps">{r().steps}</p>
            </Show>
            <button class="link-row" onClick={() => setDetails({ kind: 'recipe', id: r().id })}>
              Edit recipe →
            </button>
          </div>
        )}
      </Show>
      <label>
        Cook something else
        <input
          ref={search}
          value={query()}
          placeholder="Search recipes (Enter takes the first)"
          onInput={(e) => setQuery(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || e.ctrlKey || e.metaKey) return
            e.preventDefault()
            if (!query().trim()) close()
            else if (choices()[0]) choose(choices()[0]!)
          }}
        />
      </label>
      <div class="recipe-choices">
        <For each={choices()} fallback={<p class="muted small">No recipe found. Add recipes on the Recipes screen (7).</p>}>
          {(r) => (
            <button classList={{ suggestion: true, active: r.id === cooking()?.id }} onClick={() => choose(r)}>
              {r.title}
              <span class="muted">{slotNames(r.slots)}</span>
            </button>
          )}
        </For>
      </div>
    </div>
  )
}
