// The meal plan: breakfast, lunch and dinner per day, filled at random from your recipes, what it still
// needs (for the shopping list), and taking a cooked meal's ingredients out of what's at home. Pure, shared by web and Android (android/.../core/Meals.kt, same cases).
// See spec/data-model.md "Recipe" and "Meal".

import { addDays, startOfWeek, weekday } from './dates'
import { addQuantities, scaleQuantity, takeQuantity } from './quantity'
import { mainItemId, NO_ITEMS, parseShopInput, shopItemId, type Ingredient, type Needs, type ShopDraft, type ShopItems } from './shop'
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

/** The recipe's lines: "- 1/2 onion" → Onion, 0.5. The same thing on two lines is added up. */
export function parseIngredients(text: string): Ingredient[] {
  const out = new Map<string, Ingredient>()
  for (const raw of text.split('\n')) {
    const line = raw
      .trim()
      .replace(/^[-*•]\s*/, '')
      .replace(/^(\d+)\/([1-9]\d*)(?=[\s,])/, (_, a, b) => String(Math.round((+a / +b) * 100) / 100))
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
  /** kind cook: how many doses are cooked */
  doses: number
  /** the recipe to cook, or the one eaten again; undefined if it was deleted */
  recipe: RecipeDraft | undefined
  /** kind leftovers: the cooked meal it repeats */
  source: MealDraft | null
  /** kind cook: the meals that eat it again */
  again: MealDraft[]
}

/** Doses when you don't say: one, or one more to keep once leftovers are planned. */
const autoDoses = (p: PlannedMeal) => (p.again.length ? 2 : 1)

/**
 * Every live meal by id. Leftovers repeat the meal they were taken `from`; older records don't say which:
 * the nearest earlier lunch or dinner that was cooked (a breakfast: the nearest earlier breakfast).
 */
export function planMeals(meals: Iterable<MealDraft>, recipes: ReadonlyMap<string, RecipeDraft>): Map<string, PlannedMeal> {
  const out = new Map<string, PlannedMeal>()
  const live = [...meals].filter((m) => !m.deleted).sort(inOrder)
  for (const meal of live) {
    const r = meal.kind === 'cook' && meal.recipeId ? recipes.get(meal.recipeId) : undefined
    const recipe = r && !r.deleted ? r : undefined
    const title = meal.kind === 'cook' ? (recipe?.title ?? meal.title) : meal.kind === 'leftovers' ? 'Leftovers' : meal.note || 'Not cooking'
    out.set(meal.id, { meal, title, doses: 0, recipe, source: null, again: [] })
  }
  let breakfast: PlannedMeal | undefined
  let main: PlannedMeal | undefined
  for (const meal of live) {
    const p = out.get(meal.id)!
    if (meal.kind === 'cook') {
      if (meal.slot === 'breakfast') breakfast = p
      else main = p
    } else if (meal.kind === 'leftovers') {
      const from = meal.from ? out.get(meal.from) : meal.slot === 'breakfast' ? breakfast : main
      if (from?.meal.kind !== 'cook') continue
      from.again.push(meal)
      Object.assign(p, { title: `Leftovers: ${from.title}`, recipe: from.recipe, source: from.meal })
    }
  }
  for (const p of out.values()) if (p.meal.kind === 'cook') p.doses = p.meal.doses ?? autoDoses(p)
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
    cooked: false,
    used: {},
    doses: null,
    from: null,
    finished: false,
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
  /** also replace the random picks (not the ones you chose or cooked, nor your marks) */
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
  const replaced = (m: MealDraft) => !!o.replace && m.kind === 'cook' && !m.chosen && !m.cooked && m.date >= o.today && inStretch(m.date)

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
    if (r) out.push(newMeal(date, slot, { recipeId: r.id, title: r.title }))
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
  return r ? newMeal(date, slot, { recipeId: r.id, title: r.title }) : null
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

// ---- what the plan needs, and cooking ------------------------------------------------

/** Everything the meals still to cook from today on need, added up by shopping item (merged ones together). */
export function mealNeeds(plan: ReadonlyMap<string, PlannedMeal>, today: LocalDate, items: ShopItems = NO_ITEMS): Needs {
  const out = new Map<string, Ingredient>()
  const parsed = new Map<RecipeDraft, Ingredient[]>()
  for (const p of [...plan.values()].sort((a, b) => inOrder(a.meal, b.meal))) {
    if (p.meal.kind !== 'cook' || p.meal.cooked || p.meal.date < today || !p.recipe) continue
    let lines = parsed.get(p.recipe)
    if (!lines) parsed.set(p.recipe, (lines = parseIngredients(p.recipe.ingredients)))
    for (const g of lines) {
      const id = mainItemId(items, g.id)
      const had = out.get(id)
      out.set(id, {
        id,
        title: had?.title ?? (id === g.id ? g.title : items.get(id)!.title),
        quantity: addQuantities([had?.quantity ?? '', scaleQuantity(g.quantity, p.doses)]),
        aisle: had?.aisle || g.aisle,
      })
    }
  }
  return out
}

/** The shopping items your recipes use: what's kept at home once bought. */
export function recipeItems(recipes: Iterable<RecipeDraft>, items: ShopItems = NO_ITEMS): Set<string> {
  const out = new Set<string>()
  for (const r of recipes) if (!r.deleted) for (const g of parseIngredients(r.ingredients)) out.add(mainItemId(items, g.id))
  return out
}

export interface MealContext {
  meals: ReadonlyMap<string, Meal>
  recipes: ReadonlyMap<string, Recipe>
  items: ReadonlyMap<string, ShopItem>
  today: LocalDate
}

/**
 * Everything to write for a change to the plan or to recipes: a cooked meal that's changed, emptied or
 * unticked gives back what it took, and a deleted recipe leaves its meals still to cook empty.
 */
export function mealWrites(c: MealContext, mealChanges: MealDraft[], recipeChanges: RecipeDraft[] = []): (MealDraft | RecipeDraft | ShopDraft)[] {
  const gone = new Set(recipeChanges.filter((r) => r.deleted).map((r) => r.id))
  const meals = new Map(mealChanges.map((m) => [m.id, m]))
  for (const m of c.meals.values())
    if (!meals.has(m.id) && !m.deleted && m.kind === 'cook' && !m.cooked && m.date >= c.today && m.recipeId && gone.has(m.recipeId))
      meals.set(m.id, { ...m, deleted: true })

  const items = new Map<string, ShopDraft>()
  for (const [id, m] of meals) {
    const before = c.meals.get(id)
    if (!before?.cooked || before.deleted || (m.cooked && !m.deleted)) continue
    giveBack(c, before.used, items)
    meals.set(id, { ...m, cooked: false, used: {}, finished: false })
  }
  return [...recipeChanges, ...meals.values(), ...items.values()]
}

type Writes = (MealDraft | RecipeDraft | ShopDraft)[]

/** Puts what a meal took back at home, into `items`. */
function giveBack(c: MealContext, used: Record<string, string>, items: Map<string, ShopDraft>) {
  for (const [usedId, amount] of Object.entries(used)) {
    const id = mainItemId(c.items, usedId)
    const it = items.get(id) ?? c.items.get(id)
    if (!it || it.deleted) continue
    // "some" stays "some"
    if (it.stock !== '') items.set(id, { ...it, stock: addQuantities([it.stock ?? '', amount]) })
  }
}

/** Takes the ingredients of `doses` doses out of what's at home (`items` = already changed ones). */
function cooked(c: MealContext, p: PlannedMeal, doses: number, items = new Map<string, ShopDraft>()): Writes {
  const used: Record<string, string> = {}
  for (const g of p.recipe ? parseIngredients(p.recipe.ingredients) : []) {
    const id = mainItemId(c.items, g.id)
    const it = items.get(id) ?? c.items.get(id)
    if (!it || it.deleted) continue
    const t = takeQuantity(it.stock ?? null, scaleQuantity(g.quantity, doses), it.sizes)
    if (!t.used) continue
    used[id] = addQuantities([used[id] ?? '', t.used])
    items.set(id, { ...it, stock: t.left })
  }
  return [{ ...p.meal, cooked: true, used, doses, finished: false }, ...items.values()]
}

const cookedPlan = (c: MealContext, id: string) => {
  const p = planMeals(c.meals.values(), c.recipes).get(id)
  return p?.meal.kind === 'cook' ? p : undefined
}

/** Doses typed or stepped to: a whole number from 1 to 99, or null. */
export function readDoses(text: string): number | null {
  const n = /^\s*(\d{1,2})\s*$/.exec(text)
  return n && +n[1]! >= 1 ? +n[1]! : null
}

/**
 * Ticks a meal as cooked (its ingredients, all doses, come out of what's at home) or unticks it.
 * `doses` = how many you cooked; without it, what was planned. From then on the number is fixed.
 */
export function tickCooked(c: MealContext, id: string, doses?: number): Writes {
  const p = cookedPlan(c, id)
  if (!p) return []
  if (!p.meal.cooked) return cooked(c, p, doses ?? p.doses)
  // back to automatic if that's the same number, so leftovers planned later still count
  return mealWrites(c, [{ ...p.meal, cooked: false, used: {}, doses: p.doses === autoDoses(p) ? null : p.doses }])
}

/** Sets how many doses a meal has (null = automatic). Already cooked: what's at home is corrected too. */
export function setDoses(c: MealContext, id: string, doses: number | null): Writes {
  const p = cookedPlan(c, id)
  if (!p) return []
  if (!p.meal.cooked) return [{ ...p.meal, doses }]
  const n = doses ?? autoDoses(p)
  if (n === p.doses) return []
  // the recipe is gone: nothing to work the difference out from
  if (!p.recipe) return [{ ...p.meal, doses: n, finished: false }]
  const items = new Map<string, ShopDraft>()
  giveBack(c, p.meal.used, items)
  return cooked(c, p, n, items)
}

// ---- leftovers ---------------------------------------------------------------------------

const newestFirst = (a: PlannedMeal, b: PlannedMeal) => inOrder(b.meal, a.meal)

/** What's in the fridge: cooked with 2 doses or more and not finished, newest first. */
export const leftoversAtHome = (plan: ReadonlyMap<string, PlannedMeal>): PlannedMeal[] =>
  [...plan.values()].filter((p) => p.meal.kind === 'cook' && p.meal.cooked && !p.meal.finished && p.doses > 1).sort(newestFirst)

/** Meals still to cook can give leftovers for this many days. */
const KEEPS_DAYS = 7

/**
 * What a meal could be leftovers of: what's in the fridge, and meals to be cooked in the week before it.
 * Newest first; breakfasts come last for a lunch or dinner, and the other way round.
 */
export function leftoverChoices(plan: ReadonlyMap<string, PlannedMeal>, date: LocalDate, slot: MealSlot, today: LocalDate): PlannedMeal[] {
  const target = newMeal(date, slot)
  // yesterday's dinner may not be ticked yet
  const earliest = [addDays(date, -KEEPS_DAYS), addDays(today, -1)].sort()[1]!
  const other = (p: PlannedMeal) => ((p.meal.slot === 'breakfast') === (slot === 'breakfast') ? 0 : 1)
  return [...leftoversAtHome(plan), ...[...plan.values()].filter((p) => p.meal.kind === 'cook' && !p.meal.cooked && p.meal.date >= earliest)]
    .filter((p) => inOrder(p.meal, target) < 0)
    .sort((a, b) => other(a) - other(b) || newestFirst(a, b))
}

export interface MealPlace {
  id: string
  date: LocalDate
  slot: MealSlot
  planned: PlannedMeal | undefined
}

/** Where leftovers can go: the meals of the next week that come after it and aren't cooked yet. */
export function leftoverPlaces(plan: ReadonlyMap<string, PlannedMeal>, source: MealDraft, today: LocalDate): MealPlace[] {
  const out: MealPlace[] = []
  for (let i = 0; i <= KEEPS_DAYS; i++)
    for (const slot of MEAL_SLOTS) {
      const date = addDays(today, i)
      const planned = plan.get(mealId(date, slot))
      if (inOrder(source, newMeal(date, slot)) < 0 && !planned?.meal.cooked) out.push({ id: mealId(date, slot), date, slot, planned })
    }
  return out
}

/**
 * You finished the leftovers: off the list, and the meals after today that were going to use them
 * become empty. Today's stay: that may be when you finished them.
 */
export function finishLeftovers(c: MealContext, ids: string[]): MealDraft[] {
  const plan = planMeals(c.meals.values(), c.recipes)
  return ids.flatMap((id) => {
    const p = plan.get(id)
    if (p?.meal.kind !== 'cook') return []
    return [{ ...p.meal, finished: true }, ...p.again.filter((m) => m.date > c.today).map((m) => ({ ...m, deleted: true }))]
  })
}
