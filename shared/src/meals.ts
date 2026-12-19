// The meal plan: breakfast, lunch and dinner per day, filled at random from your recipes, and what it
// puts on the shopping list. Pure, shared by web and Android (android/.../core/Meals.kt, same cases).
// See spec/data-model.md "Recipe" and "Meal".

import { addDays, startOfWeek, weekday } from './dates'
import { addQuantities } from './quantity'
import { hasNeeds, isOwn, parseShopInput, shopItemId, type ShopDraft } from './shop'
import type { LocalDate, Meal, MealSlot, Recipe, ShopItem } from './types'

export const MEAL_SLOTS: MealSlot[] = ['breakfast', 'lunch', 'dinner']
/** A recipe comes up at most this many times in one generated stretch. */
export const MAX_REPEATS = 3
export const PLAN_DAYS = 14

type Stamp = 'updatedAt' | 'deviceId'
export type MealDraft = Omit<Meal, Stamp> & Partial<Pick<Meal, Stamp>>
export type RecipeDraft = Omit<Recipe, Stamp> & Partial<Pick<Recipe, Stamp>>

export const mealId = (date: LocalDate, slot: MealSlot) => `meal:${date}:${slot}`

const slotIndex = (s: MealSlot) => MEAL_SLOTS.indexOf(s)
const inOrder = (a: MealDraft, b: MealDraft) =>
  a.date < b.date ? -1 : a.date > b.date ? 1 : slotIndex(a.slot) - slotIndex(b.slot)

// ---- ingredients -----------------------------------------------------------------

export interface Ingredient {
  /** the shopping item it goes on */
  id: string
  title: string
  quantity: string
  aisle: string
}

/** The recipe's lines: "- 1/2 onion" → Onion, 0.5. The same thing on two lines is added up. */
export function parseIngredients(text: string): Ingredient[] {
  const out = new Map<string, Ingredient>()
  for (const raw of text.split('\n')) {
    const line = raw
      .trim()
      .replace(/^[-*•]\s*/, '')
      .replace(/^(\d+)\/([1-9]\d*)(?=\s)/, (_, a, b) => String(Math.round((+a / +b) * 100) / 100))
    const p = parseShopInput(line)
    if (!p.title) continue
    const id = shopItemId(p.title)
    const had = out.get(id)
    out.set(id, {
      id,
      title: had?.title ?? p.title,
      quantity: addQuantities([had?.quantity ?? '', p.quantity ?? '']),
      aisle: had?.aisle || (p.aisle ?? ''),
    })
  }
  return [...out.values()]
}

// ---- reading the plan ------------------------------------------------------------

export interface PlannedMeal {
  meal: MealDraft
  /** "Lasagne", "Leftovers: Lasagne", "Pizza" */
  title: string
  /** kind cook: how many times it's eaten (1 + its leftovers) */
  doses: number
  /** the recipe to cook, or the one eaten again; undefined if it was deleted */
  recipe: RecipeDraft | undefined
  /** kind leftovers: the cooked meal it repeats */
  source: MealDraft | null
}

/**
 * Every live meal by id. Leftovers repeat the nearest earlier lunch or dinner that was cooked (a
 * breakfast: the nearest earlier breakfast), which becomes one dose bigger.
 */
export function planMeals(meals: Iterable<MealDraft>, recipes: ReadonlyMap<string, RecipeDraft>): Map<string, PlannedMeal> {
  const out = new Map<string, PlannedMeal>()
  let breakfast: PlannedMeal | null = null
  let main: PlannedMeal | null = null
  for (const meal of [...meals].filter((m) => !m.deleted).sort(inOrder)) {
    const isBreakfast = meal.slot === 'breakfast'
    if (meal.kind === 'cook') {
      const r = meal.recipeId ? recipes.get(meal.recipeId) : undefined
      const recipe = r && !r.deleted ? r : undefined
      const p: PlannedMeal = { meal, title: recipe?.title ?? meal.title, doses: 1, recipe, source: null }
      if (isBreakfast) breakfast = p
      else main = p
      out.set(meal.id, p)
    } else if (meal.kind === 'leftovers') {
      const from: PlannedMeal | null = isBreakfast ? breakfast : main
      if (from) from.doses++
      out.set(meal.id, {
        meal,
        title: from ? `Leftovers: ${from.title}` : 'Leftovers',
        doses: 0,
        recipe: from?.recipe,
        source: from?.meal ?? null,
      })
    } else out.set(meal.id, { meal, title: meal.note || 'Not cooking', doses: 0, recipe: undefined, source: null })
  }
  return out
}

/** Meals still empty from `from` for `days` days, by slot. */
export function emptyMeals(meals: ReadonlyMap<string, MealDraft>, from: LocalDate, days: number, today: LocalDate): Record<MealSlot, number> {
  const out: Record<MealSlot, number> = { breakfast: 0, lunch: 0, dinner: 0 }
  for (let i = 0; i < days; i++) {
    const date = addDays(from, i)
    if (date < today) continue
    for (const slot of MEAL_SLOTS) {
      const m = meals.get(mealId(date, slot))
      if (!m || m.deleted) out[slot]++
    }
  }
  return out
}

/** "4 breakfasts and 1 dinner empty", or "" */
export function describeEmpty(n: Record<MealSlot, number>): string {
  const plural: Record<MealSlot, string> = { breakfast: 'breakfasts', lunch: 'lunches', dinner: 'dinners' }
  const parts = MEAL_SLOTS.filter((s) => n[s]).map((s) => `${n[s]} ${n[s] === 1 ? s : plural[s]}`)
  if (!parts.length) return ''
  const last = parts.pop()!
  return (parts.length ? parts.join(', ') + ' and ' : '') + last + ' empty'
}

// ---- random picks ----------------------------------------------------------------

/** The same numbers on every device for the same seed (mulberry32 over an FNV-1a hash). */
export function seededRandom(seed: string): () => number {
  let a = 0x811c9dc5 | 0
  for (let i = 0; i < seed.length; i++) a = Math.imul(a ^ seed.charCodeAt(i), 0x01000193)
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), a | 1)
    t = (t + Math.imul(t ^ (t >>> 7), t | 61)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function newMeal(date: LocalDate, slot: MealSlot, p: Partial<MealDraft> = {}): MealDraft {
  return {
    type: 'meal',
    id: mealId(date, slot),
    deleted: false,
    date,
    slot,
    kind: 'cook',
    recipeId: null,
    title: '',
    note: '',
    chosen: false,
    listed: null,
    ...p,
  }
}

/** How likely a recipe is the more often it's already in the stretch; a day apart is less likely too. */
const WEIGHT = [9, 3, 1]
const DAY_APART = 0.1

/** One random recipe for a meal, or null if none may be used. `uses` = dates each recipe is cooked on. */
function pick(pool: RecipeDraft[], uses: Map<string, LocalDate[]>, date: LocalDate, counts: (d: LocalDate) => boolean, rnd: () => number) {
  const near = [addDays(date, -1), addDays(date, 1)]
  const weights = pool.map((r) => {
    const on = uses.get(r.id) ?? []
    const n = on.filter(counts).length
    if (n >= MAX_REPEATS || on.includes(date)) return 0
    return WEIGHT[n]! * (on.some((d) => near.includes(d)) ? DAY_APART : 1)
  })
  const total = weights.reduce((a, b) => a + b, 0)
  if (total <= 0) return null
  let x = rnd() * total
  let last: RecipeDraft | null = null
  for (let i = 0; i < pool.length; i++) {
    if (!weights[i]) continue
    last = pool[i]!
    x -= weights[i]!
    if (x < 0) break
  }
  return last
}

const liveRecipes = (recipes: Iterable<RecipeDraft>) =>
  [...recipes].filter((r) => !r.deleted).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))

export interface GenerateOptions {
  from: LocalDate
  today: LocalDate
  seed: string
  days?: number
  /** also replace the random picks (not the ones you chose, nor your marks) */
  replace?: boolean
}

const ATTEMPTS = 40

/**
 * Fills the empty meals of `days` days from `from` (never before today). With too few recipes the rest
 * stays empty. Returns only the meals that change.
 */
export function generateMeals(meals: ReadonlyMap<string, MealDraft>, recipes: Iterable<RecipeDraft>, o: GenerateOptions): MealDraft[] {
  const days = o.days ?? PLAN_DAYS
  const end = addDays(o.from, days)
  const inStretch = (d: LocalDate) => d >= o.from && d < end
  const all = liveRecipes(recipes)
  const replaced = (m: MealDraft) => !!o.replace && m.kind === 'cook' && !m.chosen && m.date >= o.today && inStretch(m.date)

  const kept = new Map<string, LocalDate[]>()
  const use = (uses: Map<string, LocalDate[]>, id: string, d: LocalDate) => uses.set(id, [...(uses.get(id) ?? []), d])
  for (const m of meals.values())
    if (!m.deleted && m.kind === 'cook' && m.recipeId && !replaced(m)) use(kept, m.recipeId, m.date)

  const open: { date: LocalDate; slot: MealSlot }[] = []
  for (let i = 0; i < days; i++) {
    const date = addDays(o.from, i)
    if (date < o.today) continue
    for (const slot of MEAL_SLOTS) {
      const m = meals.get(mealId(date, slot))
      if (!m || m.deleted || replaced(m)) open.push({ date, slot })
    }
  }

  // recipes that suit several meals can run out for the last ones: try again, keep the fullest plan
  const rnd = seededRandom(o.seed)
  let best: Map<string, RecipeDraft> = new Map()
  const most = open.filter((x) => all.some((r) => r.slots.includes(x.slot))).length
  for (let a = 0; a < ATTEMPTS && best.size < most; a++) {
    const uses = new Map(kept)
    const got = new Map<string, RecipeDraft>()
    for (const { date, slot } of open) {
      const r = pick(all.filter((x) => x.slots.includes(slot)), uses, date, inStretch, rnd)
      if (!r) continue
      use(uses, r.id, date)
      got.set(mealId(date, slot), r)
    }
    if (got.size > best.size) best = got
  }

  const out: MealDraft[] = []
  for (const { date, slot } of open) {
    const had = meals.get(mealId(date, slot))
    const r = best.get(mealId(date, slot))
    if (r) out.push(newMeal(date, slot, { recipeId: r.id, title: r.title, listed: had?.listed ?? null }))
    else if (had && !had.deleted) out.push({ ...had, deleted: true })
  }
  return out
}

/** Another random recipe for one meal; null if there's no other that suits it. */
export function rerollMeal(
  meals: ReadonlyMap<string, MealDraft>,
  recipes: Iterable<RecipeDraft>,
  date: LocalDate,
  slot: MealSlot,
  seed: string,
): MealDraft | null {
  const had = meals.get(mealId(date, slot))
  const current = had && !had.deleted ? had.recipeId : null
  const pool = liveRecipes(recipes).filter((r) => r.slots.includes(slot) && r.id !== current)
  const uses = new Map<string, LocalDate[]>()
  for (const m of meals.values())
    if (!m.deleted && m.kind === 'cook' && m.recipeId && m.id !== mealId(date, slot))
      uses.set(m.recipeId, [...(uses.get(m.recipeId) ?? []), m.date])
  const from = addDays(date, -7)
  const to = addDays(date, 7)
  const rnd = seededRandom(seed)
  // asked for by hand: rather a recipe that's been used a lot than nothing
  const r = pick(pool, uses, date, (d) => d >= from && d <= to, rnd) ?? pool[Math.floor(rnd() * pool.length)]
  return r ? newMeal(date, slot, { recipeId: r.id, title: r.title, listed: had?.listed ?? null }) : null
}

// ---- the weekly run ----------------------------------------------------------------

/**
 * The weekly run: on `day` (1 = Mon … 7 = Sun, 0 = off) the two weeks from next Monday are filled.
 * Returns that Monday if a run is due and hasn't happened (`last` = date of the last one), else null.
 * `last` is null until the first plan is made by hand.
 */
export function autoPlanFrom(today: LocalDate, day: number, last: LocalDate | null): LocalDate | null {
  if (day < 1 || day > 7 || !last) return null
  const run = addDays(today, -((weekday(today) - day + 7) % 7))
  return last < run ? addDays(startOfWeek(run), 7) : null
}

// ---- the shopping list -----------------------------------------------------------

export interface MealContext {
  meals: ReadonlyMap<string, Meal>
  recipes: ReadonlyMap<string, Recipe>
  items: ReadonlyMap<string, ShopItem>
  today: LocalDate
  now: number
}

/**
 * Everything to write for a change to the plan or to recipes: the change itself, plus the shopping list
 * brought in line for the meals from today on. Each meal remembers what it has `listed`, so what you
 * bought or took off the list doesn't come back; only what changed is added or removed.
 */
export function withShopping(c: MealContext, mealChanges: MealDraft[], recipeChanges: RecipeDraft[] = []): (MealDraft | RecipeDraft | ShopDraft)[] {
  const changedRecipes = new Map(recipeChanges.map((r) => [r.id, r]))
  const recipes = new Map<string, RecipeDraft>([...c.recipes, ...changedRecipes])
  const meals = new Map<string, MealDraft>(c.meals)
  const outMeals = new Map<string, MealDraft>()
  const setMeal = (m: MealDraft) => {
    meals.set(m.id, m)
    outMeals.set(m.id, m)
  }
  mealChanges.forEach(setMeal)
  // a deleted recipe leaves its coming meals empty
  for (const m of [...meals.values()])
    if (!m.deleted && m.kind === 'cook' && m.date >= c.today && m.recipeId && changedRecipes.get(m.recipeId)?.deleted)
      setMeal({ ...m, deleted: true })

  const items = new Map<string, ShopDraft>()
  const item = (id: string) => (items.get(id) ?? c.items.get(id)) as ShopItem | undefined

  const setNeed = (it: ShopItem, meal: string, need: { quantity: string; doses: number } | null) => {
    const own = isOwn(it)
    const needs = { ...it.needs }
    if (need && need.doses > 0) needs[meal] = need
    else delete needs[meal]
    const left = Object.keys(needs).length > 0
    items.set(it.id, { ...it, needs, own: left ? own : true, onList: it.onList && (left || own) })
  }
  /** Doses more (or fewer) of an ingredient for a meal. */
  const add = (meal: string, g: Ingredient, doses: number) => {
    const it = item(g.id)
    if (doses < 0) {
      const need = it?.needs?.[meal]
      if (it && need && it.onList && !it.inCart) setNeed(it, meal, { ...need, doses: need.doses + doses })
      return
    }
    const known = it && !it.deleted ? it : undefined
    if (known?.onList) {
      const need = known.needs?.[meal]
      // in the cart but more is needed: back to "to buy"
      const back = { ...known, inCart: false, cartedAt: null, aisle: known.aisle || g.aisle }
      return setNeed(back, meal, { quantity: g.quantity, doses: (need?.doses ?? 0) + doses })
    }
    items.set(g.id, {
      ...(known ?? { type: 'shopItem', id: g.id, deleted: false, title: g.title, quantity: '', note: '', timesBought: 0, createdAt: c.now }),
      aisle: known?.aisle || g.aisle,
      onList: true,
      inCart: false,
      cartedAt: null,
      addedAt: c.now,
      needs: { [meal]: { quantity: g.quantity, doses } },
      own: false,
    } as ShopDraft)
  }
  /** Off the list for a meal, unless it's in the cart already. */
  const drop = (meal: string, id?: string) => {
    for (const key of id ? [id] : new Set([...c.items.keys(), ...items.keys()])) {
      const it = item(key)
      if (it && !it.deleted && hasNeeds(it) && it.needs![meal] && !it.inCart) setNeed(it, meal, null)
    }
  }
  const parsed = new Map<RecipeDraft, Ingredient[]>()
  const ingredients = (r: RecipeDraft | undefined) => {
    if (!r) return []
    let x = parsed.get(r)
    if (!x) parsed.set(r, (x = parseIngredients(r.ingredients)))
    return x
  }

  const plan = planMeals(meals.values(), recipes)
  for (const m of [...meals.values()].filter((x) => x.date >= c.today).sort(inOrder)) {
    const p = plan.get(m.id)
    const want = p && m.kind === 'cook' && p.recipe ? { recipeId: p.recipe.id, doses: p.doses } : null
    let had = m.listed
    if (had && had.recipeId !== want?.recipeId) {
      drop(m.id)
      had = null
    }
    const now = ingredients(p?.recipe)
    if (had && changedRecipes.has(had.recipeId)) {
      const before = ingredients(c.recipes.get(had.recipeId))
      for (const b of before) if (!now.some((n) => n.id === b.id)) drop(m.id, b.id)
      for (const n of now) {
        const b = before.find((x) => x.id === n.id)
        const it = item(n.id)
        const need = it?.needs?.[m.id]
        if (!b) add(m.id, n, had.doses)
        else if (b.quantity !== n.quantity && it && need && !it.inCart) setNeed(it, m.id, { ...need, quantity: n.quantity })
      }
    }
    if (want) {
      const more = want.doses - (had?.doses ?? 0)
      if (more) for (const g of now) add(m.id, g, more)
    }
    if (m.listed?.recipeId !== want?.recipeId || m.listed?.doses !== want?.doses) outMeals.set(m.id, { ...m, listed: want })
  }
  return [...recipeChanges, ...outMeals.values(), ...items.values()]
}
