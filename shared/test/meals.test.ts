import { describe, expect, it } from 'vitest'
import { addDays } from '../src/dates'
import {
  autoPlanFrom,
  describeEmpty,
  emptyMeals,
  finishLeftovers,
  generateMeals,
  leftoverChoices,
  leftoverPlaces,
  leftoversAtHome,
  mealId,
  mealNeeds,
  mealWrites,
  newMeal,
  parseIngredients,
  planMeals,
  readDoses,
  recipeItems,
  rerollMeal,
  seededRandom,
  setDoses,
  tickCooked,
  type MealContext,
  type MealDraft,
  type RecipeDraft,
} from '../src/meals'
import { addQuantities, restock, roundToPack, scaleQuantity, takeQuantity } from '../src/quantity'
import { addToHome, addToShopList, clearCart, haveAtHome, homeView, rowQuantity, setPack, setRowQuantity, setStock, shopItemId, shopRow, shopView, toggleCart } from '../src/shop'
import type { Meal, MealSlot, Recipe, ShopItem } from '../src/types'

// Same cases as android/.../core/MealsTest.kt

const MON = '2026-12-21'
const TODAY = '2026-12-19'
const recipe = (id: string, slots: MealSlot[], ingredients = '', p: Partial<Recipe> = {}): Recipe => ({
  type: 'recipe', id, updatedAt: 1, deviceId: 'd', deleted: false, title: id.toUpperCase(), slots, ingredients, steps: '', createdAt: 1, ...p,
})
const many = (n: number, prefix: string, slots: MealSlot[]) =>
  Array.from({ length: n }, (_, i) => recipe(`${prefix}${String(i).padStart(2, '0')}`, slots))
const byId = <T extends { id: string }>(xs: T[]) => new Map(xs.map((x) => [x.id, x]))
const cook = (date: string, slot: MealSlot, recipeId: string, p: Partial<MealDraft> = {}) => newMeal(date, slot, { recipeId, title: recipeId.toUpperCase(), ...p })
const opts = { from: MON, today: TODAY, seed: 's' }

/** A little store: applies what the meal functions return. */
function world(recipes: Recipe[]) {
  const c = { meals: new Map<string, Meal>(), recipes: byId(recipes), items: new Map<string, ShopItem>(), today: TODAY }
  const write = (...xs: ({ type: string; id: string } | null)[]) => {
    for (const x of xs) {
      const m = x!.type === 'meal' ? c.meals : x!.type === 'recipe' ? c.recipes : c.items
      ;(m as Map<string, unknown>).set(x!.id, { updatedAt: 1, deviceId: 'd', ...x })
    }
  }
  const needs = () => mealNeeds(planMeals(c.meals.values(), c.recipes), TODAY)
  const view = () => shopView(c.items.values(), needs())
  const item = (name: string) => c.items.get(shopItemId(name))!
  const row = (name: string) => shopRow(item(name), needs().get(shopItemId(name)))!
  return {
    c: c as MealContext,
    write,
    item,
    row,
    view,
    meals: (...m: MealDraft[]) => write(...mealWrites(c, m)),
    recipe: (r: Recipe) => write(...mealWrites(c, [], [r])),
    home: (text: string) => write(addToHome(text, c.items.get(shopItemId(text.replace(/^\S*\d\S*( k?g| l)? /, ''))), 1)),
    buy: (...names: string[]) => {
      for (const n of names) write(toggleCart(row(n).item, 9, row(n).amount))
      write(...clearCart(c.items.values(), recipeItems(c.recipes.values())))
    },
    cook: (date: string, slot: MealSlot) => write(...tickCooked(c, mealId(date, slot))),
    cookDoses: (date: string, slot: MealSlot, doses: number) => write(...tickCooked(c, mealId(date, slot), doses)),
    doses: (date: string, slot: MealSlot, doses: number | null) => write(...setDoses(c, mealId(date, slot), doses)),
    finish: (...ids: string[]) => write(...finishLeftovers(c, ids)),
    plan: () => planMeals(c.meals.values(), c.recipes),
    needs: (name: string) => needs().get(shopItemId(name))?.quantity,
    list: () => view().aisles.flatMap((a) => a.items).map((r) => `${r.title} ${r.amount}`.trim()).sort(),
    atHome: () => homeView(c.items.values()).flatMap((a) => a.items).map((i) => `${i.title} ${i.stock}`.trim()).sort(),
  }
}

describe('quantities', () => {
  it.each([
    [['200 g', '300 g'], '500 g'],
    [['800 g', '0,7 kg'], '1,5 kg'],
    [['5 dl', '250 ml'], '750 ml'],
    [['2', '500 g', '1'], '3 + 500 g'],
    [['2 + 500 g', '1 kg'], '2 + 1.5 kg'],
    [['a bunch', '', 'a bunch', '2'], 'a bunch + 2'],
    [['', ''], ''],
    [['1 cup', '2 cups'], '3 cup'],
    [['1 can', '2 Cans'], '3 cans'],
    [['1 box', '2 boxes'], '3 boxes'],
    [['2 large', '2 large'], '4 large'],
    [['2 fatias', '1 fatia'], '3 fatias'],
  ])('%j → %s', (qs, sum) => expect(addQuantities(qs)).toBe(sum))
  it('scales', () => {
    expect(scaleQuantity('500 g', 2)).toBe('1 kg')
    expect(scaleQuantity('1.5', 3)).toBe('4.5')
    expect(scaleQuantity('', 2)).toBe('')
  })
  it.each([
    [null, '200 g', null, '', '200 g'],
    [null, '', null, '', ''], // needed, no amount
    ['1 kg', '200 g', '800 g', '200 g', null],
    ['2 kg', '255 g', '1.745 kg', '255 g', null],
    ['200 g', '300 g', null, '200 g', '100 g'],
    ['1 kg', '1000 g', null, '1 kg', null],
    ['', '300 g', '', '', null], // some: covers it
    ['half a bag', '300 g', 'half a bag', '', null],
    ['1 kg', '', '1 kg', '', null],
    ['2 + 500 g', '3', '500 g', '2', '1'],
    ['200 g', '2', '200 g', '', '2'], // not comparable
    ['1 l', '2 tbsp', '970 ml', '30 ml', null],
    ['1 kg', '1 tsp', '1 kg', '', null], // a spoon of it: covered
    ['2 tbsp', '3 tsp', '15 ml', '15 ml', null],
    ['3 cans', '1 can', '2 cans', '1 can', null],
    ['2 cans', '300 g', '2 cans', '', '300 g'],
  ])('%j minus %j', (have, want, left, used, missing) => expect(takeQuantity(have, want)).toEqual({ left, used, missing }))
  it.each([
    ['300 g', '1 kg', '1 kg'],
    ['1.2 kg', '1 kg', '2 kg'],
    ['1 kg', '1 kg', '1 kg'],
    ['7', '6', '12'],
    ['0.5', '', '1'], // no half onions
    ['300 g', '', '300 g'],
    ['', '1 kg', '1 kg'],
    ['2 tbsp', '750 ml', '750 ml'],
    ['2 + 300 g', '500 g', '2 + 500 g'],
    ['300 g', '2', '300 g'],
    ['1.5 cans', '', '2 cans'],
  ])('%j in packs of %j → %s', (missing, pack, buy) => expect(roundToPack(missing, pack)).toBe(buy))
  it('restock', () => {
    expect(restock('200 g', '1 kg')).toBe('1.2 kg')
    expect(restock(null, '1 kg')).toBe('1 kg')
    expect(restock('200 g', '')).toBe('')
    expect(restock(null, '2 tbsp')).toBe('') // nobody buys two spoons
  })
})

describe('parseIngredients', () => {
  it('one per line, bullets and fractions, the same thing added up', () => {
    expect(parseIngredients('- 500g flour #baking\n\n• 1/2, onion\n2 tbsp, oil\nsalt\n250 g Flour')).toEqual([
      { id: 'shop:flour', title: 'Flour', quantity: '750 g', aisle: 'Baking' },
      { id: 'shop:onion', title: 'Onion', quantity: '0.5', aisle: '' },
      { id: 'shop:oil', title: 'Oil', quantity: '2 tbsp', aisle: '' },
      { id: 'shop:salt', title: 'Salt', quantity: '', aisle: '' },
    ])
  })
})

describe('planMeals', () => {
  const rs = byId([recipe('a', ['dinner']), recipe('b', ['lunch']), recipe('oats', ['breakfast'])])
  const plan = (ms: MealDraft[]) => {
    const p = planMeals(ms, rs)
    return ms.map((m) => `${p.get(m.id)!.title} ${p.get(m.id)!.doses}`)
  }
  it('leftovers that do not say from what repeat the last cooked lunch or dinner, over breakfasts and meals out', () => {
    expect(
      plan([
        cook(MON, 'dinner', 'a'),
        cook('2026-12-22', 'breakfast', 'oats'),
        newMeal('2026-12-22', 'lunch', { kind: 'out', note: 'Pizza' }),
        newMeal('2026-12-22', 'dinner', { kind: 'leftovers' }),
        newMeal('2026-12-23', 'lunch', { kind: 'leftovers' }),
        newMeal('2026-12-23', 'breakfast', { kind: 'leftovers' }),
        newMeal('2026-12-23', 'dinner', { kind: 'out' }),
      ]),
    ).toEqual(['A 2', 'OATS 2', 'Pizza 0', 'Leftovers: A 0', 'Leftovers: A 0', 'Leftovers: OATS 0', 'Not cooking 0'])
  })
  it('leftovers of the meal you said; doses you typed win', () => {
    const left = (date: string, from: string) => newMeal(date, 'lunch', { kind: 'leftovers', from })
    const a = mealId(MON, 'dinner')
    expect(plan([cook(MON, 'dinner', 'a'), cook('2026-12-22', 'dinner', 'b'), left('2026-12-23', a), left('2026-12-24', a)])).toEqual([
      'A 2',
      'B 1',
      'Leftovers: A 0',
      'Leftovers: A 0',
    ])
    expect(plan([{ ...cook(MON, 'dinner', 'a'), doses: 4 }, left('2026-12-23', a)])).toEqual(['A 4', 'Leftovers: A 0'])
    expect(plan([{ ...cook(MON, 'dinner', 'a'), doses: 1 }, left('2026-12-23', a)])).toEqual(['A 1', 'Leftovers: A 0'])
    // not cooked any more: no other meal takes its place
    expect(plan([cook(MON, 'lunch', 'b'), newMeal(MON, 'dinner', { kind: 'out' }), left('2026-12-23', a)])).toEqual(['B 1', 'Not cooking 0', 'Leftovers 0'])
  })
  it('nothing cooked before; a deleted recipe keeps its name', () => {
    expect(plan([newMeal(MON, 'lunch', { kind: 'leftovers' }), cook(MON, 'dinner', 'gone')])).toEqual(['Leftovers 0', 'GONE 1'])
  })
})

describe('generateMeals', () => {
  const plenty = [...many(6, 'b', ['breakfast']), ...many(10, 'm', ['lunch', 'dinner'])]
  it('fills two weeks: at most 3 times each, never twice a day, only recipes that suit', () => {
    for (const seed of ['1', '2', '3', '4', '5']) {
      const got = generateMeals(new Map(), plenty, { ...opts, seed })
      expect(got).toHaveLength(42)
      const count = new Map<string, number>()
      for (const m of got) {
        count.set(m.recipeId!, (count.get(m.recipeId!) ?? 0) + 1)
        expect(m.recipeId!.startsWith('b')).toBe(m.slot === 'breakfast')
      }
      expect(Math.max(...count.values())).toBeLessThanOrEqual(3)
      const days = got.map((m) => m.date + m.recipeId)
      expect(new Set(days).size).toBe(days.length)
    }
  })
  it('same seed, same plan, whatever order the recipes come in', () => {
    const ids = (rs: RecipeDraft[], seed: string) => generateMeals(new Map(), rs, { ...opts, seed }).map((m) => m.recipeId).join()
    expect(ids(plenty, 'x')).toBe(ids([...plenty].reverse(), 'x'))
    expect(ids(plenty, 'x')).not.toBe(ids(plenty, 'y'))
  })
  it('the exact picks, so Android chooses the same', () => {
    expect([1, 2, 3].map(((r) => () => Math.floor(r() * 1e6))(seededRandom(MON)))).toMatchInlineSnapshot(`
      [
        127736,
        691227,
        319175,
      ]
    `)
    expect(generateMeals(new Map(), plenty, { ...opts, seed: MON, days: 4 }).map((m) => m.recipeId).join(' ')).toMatchInlineSnapshot(`"b00 m06 m02 b01 m03 m01 b03 m05 m02 b05 m04 m08"`)
  })
  it('too few recipes: the rest stays empty', () => {
    const got = generateMeals(new Map(), many(2, 'b', ['breakfast']), opts)
    expect(got).toHaveLength(6)
    const n = emptyMeals(byId(got), MON, 14, TODAY)
    expect(n).toEqual({ breakfast: 8, lunch: 14, dinner: 14 })
    expect(describeEmpty(n)).toBe('8 breakfasts, 14 lunches and 14 dinners empty')
    expect(describeEmpty({ breakfast: 0, lunch: 0, dinner: 1 })).toBe('1 dinner empty')
  })
  it('keeps what is there, and never plans before today', () => {
    const mine = newMeal(MON, 'dinner', { kind: 'out' })
    const got = generateMeals(byId([mine]), plenty, { ...opts, today: MON })
    expect(got).toHaveLength(41)
    expect(generateMeals(new Map(), plenty, { ...opts, today: '2027-01-03' })).toHaveLength(3)
  })
  it('replace: new random picks; chosen meals, marks and past meals stay', () => {
    const old = byId(generateMeals(new Map(), plenty, opts))
    old.set(mealId(MON, 'lunch'), cook(MON, 'lunch', 'm00', { chosen: true }))
    old.set(mealId(MON, 'dinner'), newMeal(MON, 'dinner', { kind: 'leftovers' }))
    const got = generateMeals(old, plenty, { ...opts, seed: 'other', replace: true })
    expect(got).toHaveLength(40)
    expect(got.some((m) => m.id === mealId(MON, 'lunch') || m.id === mealId(MON, 'dinner'))).toBe(false)
    // no recipes left: the random ones go
    expect(generateMeals(old, [], { ...opts, replace: true }).every((m) => m.deleted)).toBe(true)
  })
})

describe('rerollMeal', () => {
  it('another one that suits the meal, or nothing', () => {
    const rs = [...many(2, 'm', ['dinner']), ...many(3, 'b', ['breakfast'])]
    const meals = byId([cook(MON, 'dinner', 'm00')])
    expect(rerollMeal(meals, rs, MON, 'dinner', 's')!.recipeId).toBe('m01')
    expect(rerollMeal(meals, rs.slice(0, 1), MON, 'dinner', 's')).toBeNull()
  })
})

describe('autoPlanFrom', () => {
  it.each([
    ['2026-12-25', 5, '2026-12-19', '2026-12-28'], // Friday: next Monday on
    ['2026-12-27', 5, '2026-12-19', '2026-12-28'], // opened on Sunday: still that run
    ['2026-12-28', 5, '2026-12-19', '2026-12-28'],
    ['2026-12-24', 5, '2026-12-19', null],
    ['2026-12-26', 5, '2026-12-25', null], // done
    ['2026-12-25', 0, '2026-12-19', null], // off
    ['2026-12-25', 5, null, null], // no first plan yet
  ])('%s day %s last %s → %s', (today, day, last, from) => expect(autoPlanFrom(today, day, last)).toBe(from))
})

describe('the shopping list and what is at home', () => {
  const curry = recipe('curry', ['dinner'], '200 g rice #dry\n1 onion\nsalt')
  const risotto = recipe('risotto', ['dinner'], '300 g rice\n0.5 onion\n2 tbsp oil')
  const start = () => world([curry, risotto])
  const TUE = addDays(MON, 1)

  it('needs of all meals add up; what you typed goes on top', () => {
    const w = start()
    w.meals(cook(MON, 'dinner', 'curry'), cook(TUE, 'dinner', 'risotto'))
    expect(w.list()).toEqual(['Oil 2 tbsp', 'Onion 2', 'Rice 500 g', 'Salt'])
    expect(w.view().aisles.map((a) => a.name)).toEqual(['Dry', ''])
    w.write(addToShopList('2 onion', undefined, 1).draft, addToShopList('batteries', undefined, 1).draft)
    expect(w.list()).toContain('Onion 4')
    expect(w.list()).toContain('Batteries')
  })
  it('a bag of rice lasts several meals', () => {
    const w = start()
    w.meals(cook(MON, 'dinner', 'curry'), cook(TUE, 'dinner', 'risotto'))
    w.write(setPack(w.row('rice').item, '1kg'))
    expect(w.row('rice')).toMatchObject({ amount: '1 kg', missing: '500 g' })
    w.buy('rice', 'onion', 'salt', 'oil')
    expect(w.list()).toEqual([])
    expect(w.atHome()).toEqual(['Oil', 'Onion 2', 'Rice 1 kg', 'Salt'])
    w.cook(MON, 'dinner')
    expect(w.atHome()).toEqual(['Oil', 'Onion 1', 'Rice 800 g', 'Salt'])
    expect(w.list()).toEqual([])
    // next weeks: only what is left counts
    w.meals(...[7, 8, 9].map((d) => cook(addDays(MON, d), 'dinner', 'curry')))
    expect(w.row('rice')).toMatchObject({ amount: '1 kg', missing: '100 g' })
  })
  it('cooking takes every dose; unticking or changing the meal gives it back', () => {
    const w = start()
    w.home('1 kg rice')
    w.meals(cook(MON, 'dinner', 'curry'), newMeal(TUE, 'lunch', { kind: 'leftovers' }))
    w.cook(MON, 'dinner')
    expect(w.atHome()).toEqual(['Rice 600 g'])
    expect(w.c.meals.get(mealId(MON, 'dinner'))).toMatchObject({ cooked: true, used: { 'shop:rice': '400 g' } })
    expect(w.list()).toEqual([])
    w.cook(MON, 'dinner')
    expect(w.atHome()).toEqual(['Rice 1 kg'])
    w.cook(MON, 'dinner')
    w.meals(cook(MON, 'dinner', 'risotto'))
    expect(w.atHome()).toEqual(['Rice 1 kg'])
    expect(w.c.meals.get(mealId(MON, 'dinner'))).toMatchObject({ cooked: false, used: {} })
  })
  it('doses: 2 once leftovers are planned, or what you say', () => {
    const w = start()
    w.home('1 kg rice')
    const dinner = mealId(MON, 'dinner')
    w.meals(cook(MON, 'dinner', 'curry'))
    expect(w.needs('rice')).toBe('200 g')
    w.meals(newMeal(TUE, 'lunch', { kind: 'leftovers', from: dinner }), newMeal(TUE, 'dinner', { kind: 'leftovers', from: dinner }))
    expect(w.needs('rice')).toBe('400 g')
    w.doses(MON, 'dinner', 3)
    expect(w.needs('rice')).toBe('600 g')
    w.doses(MON, 'dinner', null)
    expect(w.needs('rice')).toBe('400 g')
    w.cookDoses(MON, 'dinner', 4)
    expect(w.atHome()).toEqual(['Rice 200 g'])
    // corrected afterwards
    w.doses(MON, 'dinner', 2)
    expect(w.atHome()).toEqual(['Rice 600 g'])
    w.doses(MON, 'dinner', 9)
    expect(w.atHome()).toEqual([])
    w.doses(MON, 'dinner', 3)
    expect(w.atHome()).toEqual(['Rice 400 g'])
    w.cook(MON, 'dinner')
    expect(w.atHome()).toEqual(['Rice 1 kg'])
    expect(w.c.meals.get(dinner)).toMatchObject({ cooked: false, doses: 3 })
  })
  it('unticking goes back to automatic doses, unless you typed another number', () => {
    const w = start()
    w.meals(cook(MON, 'dinner', 'curry'))
    w.cook(MON, 'dinner')
    expect(w.c.meals.get(mealId(MON, 'dinner'))).toMatchObject({ cooked: true, doses: 1 })
    w.cook(MON, 'dinner')
    w.meals(newMeal(TUE, 'lunch', { kind: 'leftovers', from: mealId(MON, 'dinner') }))
    expect(w.plan().get(mealId(MON, 'dinner'))!.doses).toBe(2)
  })
  it('doses of a cooked meal whose recipe is gone change without touching what is at home', () => {
    const w = start()
    w.home('1 kg rice')
    w.meals(cook(MON, 'dinner', 'curry'))
    w.cook(MON, 'dinner')
    w.recipe({ ...curry, deleted: true })
    w.doses(MON, 'dinner', 3)
    expect(w.atHome()).toEqual(['Rice 800 g'])
    expect(leftoversAtHome(w.plan()).map((p) => `${p.title} ${p.doses}`)).toEqual(['CURRY 3'])
  })
  it('leftovers are there until you say they are finished', () => {
    const w = start()
    const [a, b] = [mealId(TODAY, 'lunch'), mealId(TODAY, 'dinner')]
    const left = () => leftoversAtHome(w.plan()).map((p) => `${p.title} ${p.doses} in ${p.again.length}`)
    w.meals(cook(TODAY, 'lunch', 'curry'), cook(TODAY, 'dinner', 'risotto'))
    w.cookDoses(TODAY, 'lunch', 2)
    w.cook(TODAY, 'dinner')
    expect(left()).toEqual(['CURRY 2 in 0'])
    w.doses(TODAY, 'dinner', 3) // food was left after all
    expect(left()).toEqual(['RISOTTO 3 in 0', 'CURRY 2 in 0'])
    // more meals than doses is fine, and buys nothing
    const list = w.list()
    for (const d of [1, 2, 3]) w.meals(newMeal(addDays(TODAY, d), 'lunch', { kind: 'leftovers', from: a }))
    w.meals(newMeal(addDays(TODAY, 1), 'dinner', { kind: 'leftovers', from: b }))
    expect(left()).toEqual(['RISOTTO 3 in 1', 'CURRY 2 in 3'])
    expect(w.list()).toEqual(list)
    w.finish(a)
    expect(left()).toEqual(['RISOTTO 3 in 1'])
    expect(w.plan().has(mealId(addDays(TODAY, 1), 'lunch'))).toBe(false)
    expect(w.plan().get(mealId(addDays(TODAY, 1), 'dinner'))!.title).toBe('Leftovers: RISOTTO')
    w.doses(TODAY, 'lunch', 3) // some left after all
    expect(left()).toEqual(['RISOTTO 3 in 1', 'CURRY 3 in 0'])
  })
  it("finishing keeps today's meal and those before", () => {
    const w = start()
    const a = mealId('2026-12-17', 'dinner')
    w.meals({ ...cook('2026-12-17', 'dinner', 'curry'), cooked: true, doses: 4 })
    for (const d of ['2026-12-18', TODAY, '2026-12-20']) w.meals(newMeal(d, 'dinner', { kind: 'leftovers', from: a }))
    w.finish(a)
    expect([...w.plan().values()].filter((p) => p.source).map((p) => `${p.meal.date} ${p.title}`)).toEqual([
      '2026-12-18 Leftovers: CURRY',
      `${TODAY} Leftovers: CURRY`,
    ])
  })
  it('what a meal can be leftovers of', () => {
    const w = start()
    const oats = recipe('oats', ['breakfast'])
    w.recipe(oats)
    w.meals(
      { ...cook('2026-12-10', 'dinner', 'risotto'), cooked: true, doses: 2 }, // still there
      cook('2026-12-17', 'dinner', 'risotto'), // never ticked
      cook(MON, 'dinner', 'curry'),
      cook(TUE, 'breakfast', 'oats'),
      cook(TUE, 'lunch', 'risotto'),
      cook(TUE, 'dinner', 'curry'),
    )
    const ids = (slot: MealSlot) => leftoverChoices(w.plan(), TUE, slot, TODAY).map((p) => p.meal.id)
    const [old, mon, oat, lunch] = [mealId('2026-12-10', 'dinner'), mealId(MON, 'dinner'), mealId(TUE, 'breakfast'), mealId(TUE, 'lunch')]
    expect(ids('dinner')).toEqual([lunch, mon, old, oat])
    expect(ids('breakfast')).toEqual([mon, old])
    // planned meals only for the week before, what's in the fridge always
    expect(leftoverChoices(w.plan(), '2026-12-30', 'dinner', TODAY).map((p) => p.meal.id)).toEqual([old])
  })
  it('where leftovers can go', () => {
    const w = start()
    w.meals(cook(TODAY, 'lunch', 'curry'), cook(TODAY, 'dinner', 'risotto'))
    w.cook(TODAY, 'lunch')
    const places = leftoverPlaces(w.plan(), w.c.meals.get(mealId(TODAY, 'lunch'))!, TODAY)
    expect(places.slice(0, 2).map((x) => [x.id, x.planned?.title])).toEqual([
      [mealId(TODAY, 'dinner'), 'RISOTTO'],
      [mealId(addDays(TODAY, 1), 'breakfast'), undefined],
    ])
    expect(places.length).toBe(1 + 7 * 3)
  })
  it.each([['2', 2], [' 12 ', 12], ['0', null], ['', null], ['1.5', null], ['100', null], ['two', null]])('doses %j → %s', (t, n) =>
    expect(readDoses(t)).toBe(n),
  )
  it('never below zero, and gives back only what it took', () => {
    const w = start()
    w.home('150 g rice')
    w.meals(cook(MON, 'dinner', 'curry'))
    expect(w.row('rice').missing).toBe('50 g')
    w.cook(MON, 'dinner')
    expect(w.atHome()).toEqual([])
    w.cook(MON, 'dinner')
    expect(w.atHome()).toEqual(['Rice 150 g'])
  })
  it('thrown away: back on the list at once', () => {
    const w = start()
    w.home('1 kg rice')
    w.meals(cook(MON, 'dinner', 'curry'))
    expect(w.list()).toEqual(['Onion 1', 'Salt'])
    w.write(setStock(w.item('rice'), null))
    expect(w.list()).toContain('Rice 200 g')
    w.write(setStock(w.item('rice'), '50g'))
    expect(w.list()).toContain('Rice 150 g')
  })
  it('"have it already" covers what is missing', () => {
    const w = start()
    w.home('50 g rice')
    w.meals(cook(MON, 'dinner', 'curry'))
    w.write(haveAtHome(w.row('rice')), haveAtHome(w.row('salt')))
    expect(w.atHome()).toEqual(['Rice 200 g', 'Salt'])
    expect(w.list()).toEqual(['Onion 1'])
  })
  it('the amount you set is on top of the meals, or what went in the cart', () => {
    const w = start()
    w.meals(cook(MON, 'dinner', 'curry'))
    expect(rowQuantity(w.row('onion'))).toBe('')
    w.write(setRowQuantity(w.row('onion'), '2', 5))
    expect([rowQuantity(w.row('onion')), w.row('onion').amount]).toEqual(['2', '3'])
    w.write(setRowQuantity(w.row('onion'), '', 5))
    expect(w.row('onion').amount).toBe('1')
    w.write(toggleCart(w.row('onion').item, 9, '1'))
    w.write(setRowQuantity(w.row('onion'), '6', 5))
    expect(w.view().cart[0]).toMatchObject({ amount: '6' })
    w.write(...clearCart(w.c.items.values(), recipeItems(w.c.recipes.values())))
    expect(w.atHome()).toEqual(['Onion 6'])
  })
  it('only ingredients are kept at home, or what you put there yourself', () => {
    const w = start()
    w.write(addToShopList('2 soap', undefined, 1).draft, addToShopList('6 eggs', undefined, 1).draft)
    w.home('2 eggs')
    w.buy('soap', 'eggs')
    expect(w.atHome()).toEqual(['Eggs 8'])
    expect(w.item('soap')).toMatchObject({ onList: false, timesBought: 1, stock: null })
  })
  it('adding to what is at home', () => {
    const w = start()
    w.home('1 kg rice')
    w.home('500 g rice')
    expect(w.atHome()).toEqual(['Rice 1.5 kg'])
    w.write(addToHome('rice', w.item('rice'), 1))
    expect(w.atHome()).toEqual(['Rice 1.5 kg'])
    expect(addToHome(' ', undefined, 1)).toBeNull()
  })
  it('past and cooked meals need nothing; a deleted recipe empties its meals', () => {
    const w = start()
    w.meals(cook(addDays(TODAY, -1), 'dinner', 'curry'), cook(MON, 'dinner', 'curry'), cook(TUE, 'dinner', 'curry'))
    w.cook(MON, 'dinner')
    expect(w.list()).toEqual(['Onion 1', 'Rice 200 g', 'Salt'])
    w.recipe({ ...curry, ingredients: '1 egg' })
    expect(w.list()).toEqual(['Egg 1'])
    w.recipe({ ...curry, deleted: true })
    expect(w.list()).toEqual([])
    expect([...w.c.meals.values()].map((m) => m.deleted)).toEqual([false, false, true])
  })
  it('regenerating keeps cooked meals', () => {
    const w = start()
    w.meals(cook(MON, 'dinner', 'curry'))
    w.cook(MON, 'dinner')
    const got = generateMeals(w.c.meals, [...w.c.recipes.values()], { ...opts, replace: true })
    expect(got.some((m) => m.id === mealId(MON, 'dinner'))).toBe(false)
  })
})
