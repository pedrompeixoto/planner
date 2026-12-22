// Meal plan and recipe writes, shared by the Meals and Recipes screens, their panels and `:plan`.
// Changes go through `mealWrites` (a changed meal gives back what it took from home). The shopping list
// is worked out from the plan and what's at home, so it needs no writes of its own.

import {
  addDays,
  autoPlanFrom,
  describeEmpty,
  emptyMeals,
  finishLeftovers,
  generateMeals,
  isLocalDate,
  leftoverChoices,
  mealId,
  mealNeeds,
  mealWrites,
  newMeal,
  PLAN_DAYS,
  planMeals,
  readDoses,
  recipeItems,
  rerollMeal,
  setDoses,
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
  type ShopItems,
} from '@planner/shared'
import { untrack } from 'solid-js'
import { store } from '../core/app'
import { today } from '../core/clock'
import { setting } from '../core/settings'
import type { Draft } from '../core/store'
import { formatShortDate } from './format'
import { askText, flash, setDetails } from './state'

/** The plan as shown: titles, doses, what leftovers refer to. Tracked. */
export const mealPlan = (): Map<string, PlannedMeal> => planMeals(store.live('meal'), store.map('recipe'))

/** What the meals still to cook need. Tracked. */
export const needs = (): Needs => needsOf(store.map('shopItem'))
/** The same for changed items: merging two moves what's needed. */
export const needsOf = (items: ShopItems): Needs => mealNeeds(mealPlan(), today(), items)
/** The shopping list. Tracked. */
export const shopList = () => shopView(store.map('shopItem').values(), needs())
/** Items your recipes use: kept at home once bought. */
export const ingredientIds = () => untrack(() => recipeItems(store.live('recipe'), store.map('shopItem')))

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
export function tick(id: string, doses?: number) {
  const was = store.peek('meal', id)?.cooked
  store.commit(tickCooked(context(), id, doses), was ? 'not cooked' : 'cooked')
}
/** Ticks or unticks a meal; ticking asks how many doses you cooked. */
export async function toggleCooked(date: LocalDate, slot: MealSlot) {
  const id = mealId(date, slot)
  const p = untrack(mealPlan).get(id)
  if (p?.meal.kind !== 'cook') return flash('Only a meal you cook can be ticked', true)
  if (p.meal.cooked) return tick(id)
  const v = await askText(`${p.title} cooked. How many doses?`, String(p.doses))
  if (v === null) return
  const n = readDoses(v)
  if (n === null && v.trim()) return flash(`Doses are a number from 1 to 99: ${v}`, true)
  tick(id, n ?? undefined)
  if ((n ?? p.doses) > 1) flash(`${p.title}: the leftovers are in At home (8)`)
}
export const cookMeal = (date: LocalDate, slot: MealSlot, r: RecipeDraft) =>
  setMeal(date, slot, { recipeId: r.id, title: r.title, chosen: true }, 'meal')
/** Makes a meal leftovers of a cooked one (`from` = its id). */
export const eatAgain = (date: LocalDate, slot: MealSlot, from: string) => setMeal(date, slot, { kind: 'leftovers', from }, 'leftovers')

/** Leftovers for a meal: the only choice at once, or its panel asks which. */
export function leftovers(date: LocalDate, slot: MealSlot) {
  const choices = untrack(() => leftoverChoices(mealPlan(), date, slot, today()))
  if (!choices.length) return flash('No leftovers for it: nothing is cooked before this meal', true)
  if (choices.length === 1) return eatAgain(date, slot, choices[0]!.meal.id)
  setDetails({ kind: 'meal', date, slot, pick: true })
}

/** You finished them: off the list, and coming meals that were going to use them become empty. */
export const finishDrafts = (ids: string[]): MealDraft[] => finishLeftovers(context(), ids)
export function finish(ids: string[]) {
  const title = untrack(() => mealPlan().get(ids[0]!)?.title)
  const d = finishDrafts(ids)
  if (!d.length) return
  store.commit(d, 'finished')
  const emptied = d.filter((m) => m.deleted).length
  flash(`${ids.length === 1 ? title : `${ids.length} leftovers`} finished${emptied ? `, ${emptied} coming ${emptied === 1 ? 'meal is' : 'meals are'} empty now` : ''} (u to undo)`)
}

/** Typed doses; empty = automatic. */
export function typeDoses(id: string, text: string) {
  const n = readDoses(text)
  if (n === null && text.trim()) return flash(`Doses are a number from 1 to 99: ${text}`, true)
  const d = setDoses(context(), id, n)
  if (d.length) store.commit(d, 'doses')
}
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
