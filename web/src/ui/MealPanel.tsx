// One meal (Enter on Meals): what to cook and how, and everything you can change it to.

import { leftoverChoices, mealId, MEAL_SLOTS, normalizeShopName, parseIngredients, scaleQuantity, type LocalDate, type MealSlot, type PlannedMeal, type Recipe } from '@planner/shared'
import { createEffect, createMemo, createSignal, For, on, onMount, Show } from 'solid-js'
import { store } from '../core/app'
import { today } from '../core/clock'
import { formatShortDate } from './format'
import { clearMeal, cookMeal, eatAgain, mealPlan, notCooking, reroll, tick, typeDoses } from './meal-actions'
import { panelKeys } from './panel'
import { setDetails } from './state'

export const SLOT_LABEL: Record<MealSlot, string> = { breakfast: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner' }
export const slotNames = (slots: MealSlot[]) => MEAL_SLOTS.filter((s) => slots.includes(s)).map((s) => SLOT_LABEL[s]).join(', ')

/** How many doses are cooked; empty = automatic. */
export function DosesField(props: { planned: PlannedMeal }) {
  return (
    <label class="doses-field">
      Doses
      <input
        type="number"
        min="1"
        max="99"
        value={props.planned.doses}
        onChange={(e) => {
          typeDoses(props.planned.meal.id, e.currentTarget.value)
          e.currentTarget.value = String(props.planned.doses)
        }}
      />
      <span class="muted small">
        {props.planned.meal.cooked ? 'Changing it corrects what is at home.' : props.planned.meal.doses ? 'Empty = automatic.' : 'Automatic: 2 once leftovers are planned from it.'}
      </span>
    </label>
  )
}

export function MealPanel(props: { date: LocalDate; slot: MealSlot; pick?: boolean }) {
  const planned = createMemo(() => mealPlan().get(mealId(props.date, props.slot)))
  const kind = () => planned()?.meal.kind
  const [query, setQuery] = createSignal('')
  /** choosing what it's leftovers of, instead of a recipe */
  const [picking, setPicking] = createSignal(false)
  createEffect(on(() => [props.date, props.slot, props.pick], () => setPicking(!!props.pick)))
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
  const sources = createMemo(() => leftoverChoices(mealPlan(), props.date, props.slot, today()))
  const found = createMemo(() => sources().filter((p) => normalizeShopName(p.title).includes(normalizeShopName(query()))))
  const eat = (p: PlannedMeal) => {
    eatAgain(props.date, props.slot, p.meal.id)
    close()
  }
  const pick = () => {
    if (sources().length === 1) return eat(sources()[0]!)
    setPicking(true)
    setQuery('')
    search.focus()
  }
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
          <input type="checkbox" checked={planned()!.meal.cooked} onChange={() => tick(planned()!.meal.id)} />
          Cooked: take its ingredients out of what's at home
        </label>
        <DosesField planned={planned()!} />
      </Show>
      <div class="row meal-buttons">
        <button onClick={() => reroll(props.date, props.slot)}>Random</button>
        <button classList={{ active: kind() === 'leftovers' }} onClick={pick}>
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
        <p class="muted small">The meal it was left over from is gone. Press Leftovers to pick another.</p>
      </Show>
      <Show when={cooking()}>
        {(r) => (
          <div class="recipe-view">
            <ul>
              <For each={parseIngredients(r().ingredients)}>
                {(g) => (
                  <li>
                    {[scaleQuantity(g.quantity, planned()?.doses ?? 1), g.title].filter(Boolean).join(', ')}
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
        {picking() ? 'Leftovers of' : 'Cook something else'}
        <input
          ref={search}
          value={query()}
          placeholder={picking() ? 'Search (Enter takes the first)' : 'Search recipes (Enter takes the first)'}
          onInput={(e) => setQuery(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || e.ctrlKey || e.metaKey) return
            e.preventDefault()
            if (picking()) found()[0] ? eat(found()[0]!) : close()
            else if (!query().trim()) close()
            else if (choices()[0]) choose(choices()[0]!)
          }}
        />
      </label>
      <Show when={picking()}>
        <div class="recipe-choices">
          <For each={found()} fallback={<p class="muted small">Nothing is cooked before this meal.</p>}>
            {(p) => (
              <button classList={{ suggestion: true, active: p.meal.id === planned()?.source?.id }} onClick={() => eat(p)}>
                {p.title}
                <span class="muted">{p.meal.cooked ? `${p.doses} doses, cooked` : 'to cook'} {formatShortDate(p.meal.date)}</span>
              </button>
            )}
          </For>
        </div>
        <button class="link-row" onClick={() => setPicking(false)}>
          Cook something instead →
        </button>
      </Show>
      <div class="recipe-choices" hidden={picking()}>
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
