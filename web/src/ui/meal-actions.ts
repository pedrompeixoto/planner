// Meal plan and recipe writes, shared by the Meals and Recipes screens, their panels and `:plan`.
// Changes go through `mealWrites` (a changed meal gives back what it took from home). The shopping list
// is worked out from the plan and what's at home, so it needs no writes of its own.

import {
  addDays,
  autoPlanFrom,
  describeEmpty,
  emptyMeals,
  generateMeals,
  isLocalDate,
  mealId,
  mealNeeds,
  mealWrites,
  newMeal,
  PLAN_DAYS,
  planMeals,
  recipeItems,
  rerollMeal,
  shopView,
  startOfWeek,
  tickCooked,
  uuidv7,
  type LocalDate,
  type MealContext,
  type MealDraft,
  type MealSlot,
  type Needs,
  type PlannedMeal,
  type RecipeDraft,
} from '@planner/shared'
import { untrack } from 'solid-js'
import { store } from '../core/app'
import { today } from '../core/clock'
import { setting } from '../core/settings'
import type { Draft } from '../core/store'
import { formatShortDate } from './format'
import { flash } from './state'

/** The plan as shown: titles, doses, what leftovers refer to. Tracked. */
export const mealPlan = (): Map<string, PlannedMeal> => planMeals(store.live('meal'), store.map('recipe'))

/** What the meals still to cook need. Tracked. */
export const needs = (): Needs => mealNeeds(mealPlan(), today())
/** The shopping list. Tracked. */
export const shopList = () => shopView(store.map('shopItem').values(), needs())
/** Items your recipes use: kept at home once bought. */
export const ingredientIds = () => untrack(() => recipeItems(store.live('recipe')))

const context = (): MealContext =>
  untrack(() => ({ meals: store.map('meal'), recipes: store.map('recipe'), items: store.map('shopItem'), today: today() }))
const drafts = (meals: MealDraft[], recipes: RecipeDraft[] = []): Draft[] => mealWrites(context(), meals, recipes)

export const commitMeals = (meals: MealDraft[], label: string) => store.commit(drafts(meals), label)
export const commitRecipes = (recipes: RecipeDraft[], label: string) => store.commit(drafts([], recipes), label)

export const nextMonday = () => addDays(startOfWeek(today()), 7)

// ---- one meal ------------------------------------------------------------------------

export const setMeal = (date: LocalDate, slot: MealSlot, p: Partial<MealDraft>, label: string) =>
  commitMeals([newMeal(date, slot, p)], label)

/** Cooked: its ingredients come out of what's at home. Again: they go back. */
export function toggleCooked(date: LocalDate, slot: MealSlot) {
  const m = store.peek('meal', mealId(date, slot))
  if (!m || m.deleted || m.kind !== 'cook') return flash('Only a meal you cook can be ticked', true)
  store.commit(tickCooked(context(), m.id), m.cooked ? 'not cooked' : 'cooked')
}
export const cookMeal = (date: LocalDate, slot: MealSlot, r: RecipeDraft) =>
  setMeal(date, slot, { recipeId: r.id, title: r.title, chosen: true }, 'meal')
export const leftovers = (date: LocalDate, slot: MealSlot) => setMeal(date, slot, { kind: 'leftovers' }, 'leftovers')
export const notCooking = (date: LocalDate, slot: MealSlot, note: string) => setMeal(date, slot, { kind: 'out', note }, 'not cooking')

export function clearMeal(date: LocalDate, slot: MealSlot) {
  const m = store.peek('meal', mealId(date, slot))
  if (m && !m.deleted) commitMeals([{ ...m, deleted: true }], 'clear meal')
}

export function reroll(date: LocalDate, slot: MealSlot) {
  const m = untrack(() => rerollMeal(store.map('meal'), store.live('recipe'), date, slot, uuidv7()))
  if (!m) return flash(`No other recipe for ${slot}: add one on Recipes (7)`, true)
  commitMeals([m], 'another recipe')
}

// ---- generating ------------------------------------------------------------------------

/** Fills two weeks from `from`; `replace` also swaps the random picks for new ones. */
export function generate(from: LocalDate, replace: boolean) {
  const meals = untrack(() => store.map('meal'))
  const recipes = untrack(() => store.live('recipe'))
  if (!recipes.length) return flash('Add some recipes first (7)', true)
  const changes = generateMeals(meals, recipes, { from, today: today(), seed: uuidv7(), replace })
  // the first plan made by hand switches the weekly one on
  const first: Draft[] = setting('mealPlanLast') ? [] : [{ type: 'setting', id: 'mealPlanLast', deleted: false, value: today() }]
  if (changes.length) store.commit([...drafts(changes), ...first], replace ? 'new plan' : 'plan meals')
  const empty = describeEmpty(emptyMeals(untrack(() => store.map('meal')), from, PLAN_DAYS, today()))
  const n = changes.filter((m) => !m.deleted).length
  flash(`${n ? `Planned ${n} meals from ${formatShortDate(from)}` : 'Nothing to fill'}${empty ? ` · ${empty}: add more recipes` : ''}`)
}

/** `:plan 2026-12-28` / `:replan`; no date = next Monday. */
export function planFromText(text: string, replace: boolean) {
  const d = text.trim() || nextMonday()
  if (!isLocalDate(d)) return flash(`Not a date (YYYY-MM-DD): ${d}`, true)
  generate(d, replace)
}

/**
 * The weekly run, if it's due: fills the two weeks from next Monday. Seeded by that date, so two
 * devices running it at once pick the same meals. Not an undo step: nobody pressed anything.
 */
export function runWeeklyPlan() {
  untrack(() => {
    const from = autoPlanFrom(today(), setting('mealPlanDay'), setting('mealPlanLast'))
    if (!from || !store.live('recipe').length) return
    const changes = generateMeals(store.map('meal'), store.live('recipe'), { from, today: today(), seed: from })
    store.writeLocal([...drafts(changes), { type: 'setting', id: 'mealPlanLast', deleted: false, value: today() }])
    if (changes.length) flash(`Planned ${changes.length} meals from ${formatShortDate(from)}`)
  })
}
