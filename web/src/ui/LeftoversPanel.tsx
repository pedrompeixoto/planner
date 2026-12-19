// Leftovers in the fridge (Enter on them in At home): put them in coming meals, or say they're finished.

import { leftoverPlaces, normalizeShopName, type MealPlace } from '@planner/shared'
import { createEffect, createMemo, createSignal, For, onMount, Show } from 'solid-js'
import { today } from '../core/clock'
import { formatShortDate } from './format'
import { eatAgain, finish, mealPlan } from './meal-actions'
import { DosesField, SLOT_LABEL } from './MealPanel'
import { panelKeys } from './panel'
import { flash, setDetails } from './state'

export function LeftoversPanel(props: { id: string }) {
  const planned = createMemo(() => {
    const p = mealPlan().get(props.id)
    return p?.meal.kind === 'cook' ? p : undefined
  })
  const [query, setQuery] = createSignal('')
  const close = () => setDetails(null)
  let search!: HTMLInputElement
  onMount(() => search?.focus())
  // emptied or finished elsewhere
  createEffect(() => (!planned() || planned()!.meal.finished) && close())

  const label = (x: MealPlace) => `${x.date === today() ? 'Today' : formatShortDate(x.date)} · ${SLOT_LABEL[x.slot]}`
  const places = createMemo(() => {
    const q = normalizeShopName(query())
    return planned() ? leftoverPlaces(mealPlan(), planned()!.meal, today()).filter((x) => normalizeShopName(label(x)).includes(q)) : []
  })
  /** a lunch or dinner for a lunch or dinner, a breakfast for a breakfast, if there's one */
  const firstEmpty = () => {
    const empty = places().filter((x) => !x.planned)
    const breakfast = planned()?.meal.slot === 'breakfast'
    return empty.find((x) => (x.slot === 'breakfast') === breakfast) ?? empty[0]
  }
  const add = (x: MealPlace) => {
    const title = planned()!.title
    eatAgain(x.date, x.slot, props.id)
    setQuery('')
    flash(`${title} added to ${label(x)}${x.planned ? `, instead of ${x.planned.title}` : ''} (u to undo)`)
  }

  return (
    <Show when={planned()}>
      {(p) => (
        <div class="panel meal-panel" onKeyDown={panelKeys(close)}>
          <div class="panel-head">
            <span class="muted">Leftovers · cooked {formatShortDate(p().meal.date)}</span>
            <button class="ghost" onClick={close}>
              Done <kbd>Esc</kbd>
            </button>
          </div>
          <h2 class="meal-title">{p().title}</h2>
          <DosesField planned={p()} />
          <div class="row meal-buttons">
            <button onClick={() => finish([props.id])}>Finished</button>
          </div>
          <label>
            Add to a meal
            <input
              ref={search}
              value={query()}
              placeholder="Search days and meals (Enter takes the first empty one)"
              onInput={(e) => setQuery(e.currentTarget.value)}
              onKeyDown={(e) => {
                if (e.key !== 'Enter' || e.ctrlKey || e.metaKey) return
                e.preventDefault()
                const x = firstEmpty()
                if (x) add(x)
                else flash('No empty meal there: click one to replace it', true)
              }}
            />
          </label>
          <div class="recipe-choices">
            <For each={places()}>
              {(x) => (
                <button classList={{ suggestion: true, active: x.planned?.source?.id === props.id }} onClick={() => add(x)}>
                  {label(x)}
                  <span class="muted">{x.planned?.title ?? 'empty'}</span>
                </button>
              )}
            </For>
          </div>
        </div>
      )}
    </Show>
  )
}
