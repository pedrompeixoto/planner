// One recipe (Enter on Recipes): name, meals, ingredients, steps. Saved when it closes, however it closes.

import { MEAL_SLOTS, parseIngredients, type MealSlot } from '@planner/shared'
import { createSignal, For, onCleanup, onMount } from 'solid-js'
import { store } from '../core/app'
import { SLOT_LABEL } from './MealPanel'
import { commitRecipes } from './meal-actions'
import { panelKeys } from './panel'
import { setDetails } from './state'

export function RecipePanel(props: { id: string }) {
  const id = props.id
  const r = store.peek('recipe', id)
  const [title, setTitle] = createSignal(r?.title ?? '')
  const [slots, setSlots] = createSignal<MealSlot[]>(r?.slots ?? [])
  const [ingredients, setIngredients] = createSignal(r?.ingredients ?? '')
  const [steps, setSteps] = createSignal(r?.steps ?? '')
  const close = () => setDetails(null)
  let area!: HTMLTextAreaElement
  onMount(() => (r ? area.focus() : close()))

  onCleanup(() => {
    const cur = store.peek('recipe', id)
    if (!cur || cur.deleted) return
    const next = { ...cur, title: title().trim() || cur.title, slots: slots(), ingredients: ingredients().trim(), steps: steps().trim() }
    if (next.title !== cur.title || next.slots.join() !== cur.slots.join() || next.ingredients !== cur.ingredients || next.steps !== cur.steps)
      commitRecipes([next], 'recipe')
  })

  const toggle = (s: MealSlot) => setSlots(MEAL_SLOTS.filter((x) => (x === s ? !slots().includes(x) : slots().includes(x))))
  const read = () =>
    parseIngredients(ingredients())
      .map((g) => [g.quantity, g.title].filter(Boolean).join(', '))
      .join(' · ')

  return (
    <div class="panel" onKeyDown={panelKeys(close)}>
      <div class="panel-head">
        <span class="muted">Recipe</span>
        <button class="ghost" onClick={close}>
          Done <kbd>Esc</kbd>
        </button>
      </div>
      <input class="panel-title" value={title()} onInput={(e) => setTitle(e.currentTarget.value)} />
      <div class="row">
        <For each={MEAL_SLOTS}>
          {(s) => (
            <label class="check-label">
              <input type="checkbox" checked={slots().includes(s)} onChange={() => toggle(s)} />
              {SLOT_LABEL[s]}
            </label>
          )}
        </For>
      </div>
      <label>
        Ingredients for one dose, one per line: quantity, ingredient
        <textarea
          ref={area}
          rows={9}
          value={ingredients()}
          placeholder={'500 g, flour #baking\n2 cans, tomatoes\nsalt'}
          onInput={(e) => setIngredients(e.currentTarget.value)}
        />
        <small class="field-hint">{read() || 'Each line goes on the shopping list when the recipe is planned'}</small>
      </label>
      <label>
        Steps
        <textarea rows={9} value={steps()} onInput={(e) => setSteps(e.currentTarget.value)} />
      </label>
    </div>
  )
}
