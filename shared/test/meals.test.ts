import { describe, expect, it } from 'vitest'
import { addDays } from '../src/dates'
import {
  autoPlanFrom,
  describeEmpty,
  emptyMeals,
  generateMeals,
  mealId,
  newMeal,
  parseIngredients,
  planMeals,
  rerollMeal,
  seededRandom,
  withShopping,
  type MealContext,
  type MealDraft,
  type RecipeDraft,
} from '../src/meals'
import { addQuantities, scaleQuantity } from '../src/quantity'
import { addToShopList, checkOut, removeFromShopList, renameShopItem, setOwnQuantity, shopItemId, shopQuantity, toggleCart } from '../src/shop'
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

/** A little store: applies what withShopping returns. */
function world(recipes: Recipe[]) {
  const c = { meals: new Map<string, Meal>(), recipes: byId(recipes), items: new Map<string, ShopItem>(), today: TODAY, now: 50 }
  const write = (xs: { type: string; id: string }[]) => {
    for (const x of xs) {
      const m = x.type === 'meal' ? c.meals : x.type === 'recipe' ? c.recipes : c.items
      ;(m as Map<string, unknown>).set(x.id, { updatedAt: 1, deviceId: 'd', ...x })
    }
  }
  return {
    c: c as MealContext,
    write,
    meals: (...m: MealDraft[]) => write(withShopping(c, m)),
    recipe: (r: Recipe) => write(withShopping(c, [], [r])),
    item: (name: string) => c.items.get(shopItemId(name))!,
    list: () => [...c.items.values()].filter((i) => i.onList && !i.deleted).map((i) => `${i.title} ${shopQuantity(i)}`.trim()).sort(),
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
  ])('%j → %s', (qs, sum) => expect(addQuantities(qs)).toBe(sum))
  it('scales', () => {
    expect(scaleQuantity('500 g', 2)).toBe('1 kg')
    expect(scaleQuantity('1.5', 3)).toBe('4.5')
    expect(scaleQuantity('', 2)).toBe('')
  })
})

describe('parseIngredients', () => {
  it('one per line, bullets and fractions, the same thing added up', () => {
    expect(parseIngredients('- 500g flour #baking\n\n• 1/2 onion\n2 tbsp oil\nsalt\n250 g Flour')).toEqual([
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
  it('leftovers repeat the last cooked lunch or dinner, over breakfasts and meals out', () => {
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
    ).toEqual(['A 3', 'OATS 2', 'Pizza 0', 'Leftovers: A 0', 'Leftovers: A 0', 'Leftovers: OATS 0', 'Not cooking 0'])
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

describe('the shopping list', () => {
  const lasagne = recipe('lasagne', ['dinner'], '250 g pasta #dry\n200 g mince\nsalt')
  const bolognese = recipe('bolognese', ['dinner'], '100 g pasta\n300 g mince\n1 onion')
  const start = () => world([lasagne, bolognese])
  const TUE = addDays(MON, 1)

  it('adds up what the meals need, on top of what you typed', () => {
    const w = start()
    w.write([addToShopList('2 onion', undefined, 1).draft!])
    w.meals(cook(MON, 'dinner', 'lasagne'), cook(TUE, 'dinner', 'bolognese'))
    expect(w.list()).toEqual(['Mince 500 g', 'Onion 3', 'Pasta 350 g', 'Salt'])
    expect(w.item('pasta').aisle).toBe('Dry')
    expect(w.c.meals.get(mealId(MON, 'dinner'))!.listed).toEqual({ recipeId: 'lasagne', doses: 1 })
  })
  it('a second run adds nothing, also after buying or removing', () => {
    const w = start()
    w.meals(cook(MON, 'dinner', 'lasagne'))
    expect(withShopping(w.c, [])).toEqual([])
    w.write([checkOut(w.item('mince')), removeFromShopList(w.item('salt'))])
    w.meals(newMeal(TUE, 'lunch', { kind: 'out' }))
    expect(w.list()).toEqual(['Pasta 250 g'])
  })
  it('leftovers: one more dose, and back', () => {
    const w = start()
    w.meals(cook(MON, 'dinner', 'lasagne'))
    w.write([checkOut(w.item('mince'))])
    w.meals(newMeal(TUE, 'lunch', { kind: 'leftovers' }))
    expect(w.list()).toEqual(['Mince 200 g', 'Pasta 500 g', 'Salt'])
    w.meals({ ...w.c.meals.get(mealId(TUE, 'lunch'))!, deleted: true })
    expect(w.list()).toEqual(['Pasta 250 g', 'Salt'])
  })
  it('swapping a meal: the old ingredients go unless bought or in the cart', () => {
    const w = start()
    w.meals(cook(MON, 'dinner', 'lasagne'))
    w.write([toggleCart(w.item('salt'), 9)])
    w.meals(cook(MON, 'dinner', 'bolognese', { listed: w.c.meals.get(mealId(MON, 'dinner'))!.listed }))
    expect(w.list()).toEqual(['Mince 300 g', 'Onion 1', 'Pasta 100 g', 'Salt'])
    w.meals({ ...w.c.meals.get(mealId(MON, 'dinner'))!, kind: 'out', recipeId: null })
    expect(w.list()).toEqual(['Salt'])
  })
  it('what you typed stays when the meal goes; an old quantity does not count', () => {
    const w = start()
    w.write([removeFromShopList(addToShopList('3 onion', undefined, 1).draft as ShopItem)])
    w.meals(cook(MON, 'dinner', 'bolognese'))
    expect(w.list()).toContain('Onion 1')
    w.write([addToShopList('2 onion', w.item('onion'), 2).draft!])
    expect(w.list()).toContain('Onion 3')
    w.meals({ ...w.c.meals.get(mealId(MON, 'dinner'))!, deleted: true })
    expect(w.list()).toEqual(['Onion 2'])
  })
  it('your own quantity can be set and taken away', () => {
    const w = start()
    w.meals(cook(MON, 'dinner', 'bolognese'))
    w.write([setOwnQuantity(w.item('onion'), '2')])
    expect(w.list()).toContain('Onion 3')
    w.write([setOwnQuantity(w.item('onion'), '')])
    expect(w.list()).toContain('Onion 1')
  })
  it('editing a recipe updates its coming meals', () => {
    const w = start()
    w.meals(cook(MON, 'dinner', 'lasagne'), newMeal(TUE, 'lunch', { kind: 'leftovers' }))
    w.write([checkOut(w.item('salt'))])
    w.recipe({ ...lasagne, ingredients: '300 g pasta\nsalt\n1 egg' })
    expect(w.list()).toEqual(['Egg 2', 'Pasta 600 g'])
  })
  it('deleting a recipe empties its coming meals', () => {
    const w = start()
    w.meals(cook(MON, 'dinner', 'lasagne'))
    w.recipe({ ...lasagne, deleted: true })
    expect(w.list()).toEqual([])
    expect(w.c.meals.get(mealId(MON, 'dinner'))!.deleted).toBe(true)
  })
  it('past meals add nothing', () => {
    const w = start()
    w.meals(cook(addDays(TODAY, -1), 'dinner', 'lasagne'), newMeal(TODAY, 'lunch', { kind: 'leftovers' }))
    expect(w.list()).toEqual([])
  })
  it('renaming an item keeps what the meals need', () => {
    const w = start()
    w.meals(cook(MON, 'dinner', 'bolognese'))
    const [m] = renameShopItem(w.item('onion'), 'red onion', undefined)
    expect(shopQuantity(m as ShopItem)).toBe('1')
  })
})
