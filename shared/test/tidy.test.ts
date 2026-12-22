import { describe, expect, it } from 'vitest'
import { mealId, mealNeeds, mealWrites, newMeal, planMeals, recipeItems, tickCooked } from '../src/meals'
import { describeSizes, inBuyUnit, parseSizes, roundToPack, takeQuantity } from '../src/quantity'
import { addToHome, addToShopList, checkOut, describeShopInput, findShopItem, mainItemId, newShopItem, renameShopItem, separate, shopItemId, shopRow, shopView, suggestShopItems, type ShopDraft } from '../src/shop'
import { aisleWrites, applyReview, keepInLine, matchAisle, previewLine, reviewAsk, reviewLines, withoutAisle, type SizeAnswer } from '../src/tidy'
import type { Meal, Recipe, ShopItem, Sizes } from '../src/types'

// Same cases as android/.../core/TidyTest.kt

const TODAY = '2026-12-19'
const onion: Sizes = { unit: '', base: 'g', each: { '': 125 } }
const flour: Sizes = { unit: 'g', base: 'g', each: { cup: 125, tbsp: 8 } }
const cans: Sizes = { unit: 'can', base: 'g', each: { can: 400, '': 100 } }
const item = (title: string, p: Partial<ShopItem> = {}): ShopItem => ({ ...newShopItem(shopItemId(title), title, 1), onList: true, ...p })

/** Items, and a recipe cooked tomorrow with these ingredients. */
function world(items: ShopItem[], ingredients = '') {
  const map = new Map(items.map((i) => [i.id, i]))
  const recipe: Recipe = { type: 'recipe', id: 'r', updatedAt: 1, deviceId: 'd', deleted: false, title: 'R', slots: ['dinner'], ingredients, steps: '', createdAt: 1 }
  const recipes = new Map([['r', recipe]])
  const meal = { ...newMeal('2026-12-20', 'dinner', { recipeId: 'r' }), updatedAt: 1, deviceId: 'd' } as Meal
  const meals = new Map([[meal.id, meal]])
  const needsOf = (m: ReadonlyMap<string, ShopItem>) => mealNeeds(planMeals(meals.values(), recipes), TODAY, m)
  const write = (...xs: ({ type: string; id: string } & Record<string, unknown> | ShopDraft | ReturnType<typeof tickCooked>[number])[]) => {
    for (const x of xs) (x.type === 'meal' ? (meals as Map<string, unknown>) : (map as Map<string, unknown>)).set(x.id, { updatedAt: 1, deviceId: 'd', ...x })
  }
  return {
    map, meals, recipes, needsOf, write,
    get: (name: string) => map.get(shopItemId(name))!,
    list: () => shopView(map.values(), needsOf(map)).aisles.flatMap((a) => a.items).map((r) => `${r.title} ${r.amount}`.trim()).sort(),
    ctx: () => ({ meals, recipes, items: map, today: TODAY }),
  }
}
type World = ReturnType<typeof world>
/** An answer to the world's question, by name. */
function answer(w: World, sizes: Record<string, SizeAnswer>, merge: string[][] = []) {
  const ask = reviewAsk(w.map, w.needsOf(w.map))
  const at = (name: string) => ask.ids.indexOf(shopItemId(name))
  const all: (SizeAnswer | null)[] = ask.ids.map(() => null)
  for (const [name, s] of Object.entries(sizes)) all[at(name)] = s
  return reviewLines(ask, { sizes: all, merge: merge.map((g) => g.map(at)) }, w.map, w.needsOf)
}
const apply = (w: World, lines: ReturnType<typeof answer>) => {
  const r = applyReview(lines, w.map, w.needsOf, 5)
  w.write(...r.drafts)
  return r
}

describe('sizes', () => {
  it.each([
    ['2 + 500 g', onion, '', '6'],
    ['450 g', onion, '', '4'], // whole pieces
    ['2', onion, '', '2'],
    ['2 cup', flour, '', '250 g'],
    ['2 cup + 1 kg', flour, '', '1.25 kg'],
    ['2 cans + 400 g', cans, '', '3 cans'],
    ['400 g', cans, '', '1 can'],
    ['2 + a few', onion, '', '2 + a few'], // not known
    ['1 lb', flour, '', '454 g'],
    ['2 + 500 g', onion, '1 kg', '750 g'], // sold by weight
    ['2 tbsp', { unit: 'ml', base: 'ml', each: {} } as Sizes, '', '30 ml'],
    ['2 + a bunch', { unit: 'g', base: 'g', each: { '': 5, 'a bunch': 30 } } as Sizes, '', '40 g'],
    ['2 + 500 g', null, '', '2 + 500 g'],
  ])('%j in the unit it is bought in', (q, s, pack, out) => expect(inBuyUnit(q, s, pack)).toBe(out))

  it.each([
    ['1 kg', '2 cup', flour, '750 g', '250 g', null],
    ['200 g', '2 cup', flour, null, '200 g', '0.4 cup'],
    ['2 + 500 g', '3', onion, '375 g', '2 + 125 g', null], // pieces first
    ['1 kg', '2 tbsp', flour, '984 g', '16 g', null],
    ['2 cans', '300 g', cans, '1.25 can', '0.75 can', null],
    ['1 jar', '300 g', cans, '1 jar', '', '300 g'], // a jar isn't known
    ['1 kg', '1 tsp', flour, '1 kg', '', null], // nor a tsp: a spoon is covered
    ['', '2 cup', flour, '', '', null],
  ])('%j minus %j', (have, want, s, left, used, missing) =>
    expect(takeQuantity(have, want, s)).toEqual({ left: left && left.replace('1.25 can', '1.25 cans'), used, missing }))

  it('rounds up to packs', () => {
    expect(roundToPack('2 cup', '1 kg', flour)).toBe('1 kg')
    expect(roundToPack('2 + 500 g', '', onion)).toBe('6')
  })

  it('are written and read as text', () => {
    expect(describeSizes(cans)).toBe('1 can ≈ 400 g, 1 ≈ 100 g')
    expect(parseSizes('1 can ≈ 400 g, 1 ≈ 100 g', cans)).toEqual(cans)
    expect(parseSizes('can = 0,5 kg', cans)).toEqual({ unit: 'can', base: 'g', each: { can: 500 } })
    expect(parseSizes('a bunch = 30g', null)).toEqual({ unit: 'g', base: 'g', each: { 'a bunch': 30 } })
    // what it's bought in is no longer known
    expect(parseSizes('1 cups = 120 g', cans)).toEqual({ unit: 'g', base: 'g', each: { cup: 120 } })
    expect(parseSizes(' ', cans)).toBeNull()
    for (const bad of ['1 can', '2 cans = 800 g', '1 can = 0 g', '1 can = 400 g, 1 cup = 200 ml', '= 5 g', '1 g = 2 g'])
      expect(parseSizes(bad, cans), bad).toBeUndefined()
  })
})

describe('aisles', () => {
  it('matches the ones in use', () => {
    expect(matchAisle(' dairy ', ['Dairy'])).toBe('Dairy')
    expect(matchAisle('pão', ['Pao'])).toBe('Pao')
    expect(matchAisle('frozen food', [])).toBe('Frozen food')
    for (const none of [null, '', 'Other', 3, 'x'.repeat(41)]) expect(matchAisle(none, [])).toBeNull()
  })
  it('asks for what has none, and sets only what still has none', () => {
    const w = world([item('Milk', { aisle: 'Dairy' }), item('Bananas'), item('Soap'), item('Tea'), item('Salt', { onList: false }), item('Eggs', { inCart: true })], 'rice\nbeans #tins')
    const asked = withoutAisle(w.map, w.needsOf(w.map))
    expect(asked.map((x) => x.title).sort()).toEqual(['Bananas', 'Rice', 'Soap', 'Tea'])
    const ids = ['Bananas', 'Rice', 'Soap', 'Tea'].map(shopItemId)
    w.write(item('Bananas', { aisle: 'Fruit' }), item('Tea', { inCart: true }))
    const d = aisleWrites(ids, ['Produce', 'Pantry', null, 'Drinks'], w.map, w.needsOf(w.map))
    expect(d.map((x) => [x.title, x.aisle, x.onList])).toEqual([['Rice', 'Pantry', false]])
  })
})

describe('merged items', () => {
  const merged = () => world([item('Tomatoes', { onList: false, aisle: 'Produce' }), item('Tomato', { onList: false, sameAs: 'shop:tomatoes' })], '3 tomato\n400 g tomatoes')
  it('recipes and typed text mean the kept one', () => {
    const w = merged()
    expect(w.list()).toEqual(['Tomatoes 3 + 400 g'])
    expect([...recipeItems(w.recipes.values(), w.map)]).toEqual(['shop:tomatoes'])
    const kept = findShopItem(w.map, 'tomato')
    expect(addToShopList('2 tomato', kept, 5)).toMatchObject({ id: 'shop:tomatoes', draft: { id: 'shop:tomatoes', title: 'Tomatoes', quantity: '2', onList: true } })
    expect(addToHome('1 kg tomato', kept, 5)).toMatchObject({ id: 'shop:tomatoes', title: 'Tomatoes', stock: '1 kg' })
    expect(describeShopInput('2 tomato', kept)).toBe('🛒 Tomatoes · 2 · Produce')
    expect(suggestShopItems(w.map.values(), 'tom').map((x) => x.title)).toEqual(['Tomatoes'])
  })
  it('cooking takes both out of the kept one, and gives them back', () => {
    const w = merged()
    w.write({ ...w.get('Tomatoes'), stock: '5 + 1 kg' })
    w.write(...tickCooked(w.ctx(), mealId('2026-12-20', 'dinner')))
    expect(w.get('Tomatoes').stock).toBe('2 + 600 g')
    expect(w.meals.get('meal:2026-12-20:dinner')!.used).toEqual({ 'shop:tomatoes': '3 + 400 g' })
    w.write(...tickCooked(w.ctx(), mealId('2026-12-20', 'dinner')))
    expect(w.get('Tomatoes').stock).toBe('5 + 1 kg')
    // taken under the other name, before the merge
    w.write(...mealWrites({ ...w.ctx(), meals: new Map([['m', { ...w.meals.values().next().value!, id: 'm', cooked: true, used: { 'shop:tomato': '1' } }]]) }, [
      { ...w.meals.values().next().value!, id: 'm', cooked: false },
    ]))
    expect(w.get('Tomatoes').stock).toBe('6 + 1 kg')
  })
  it('separate, forgetting and renaming the kept one', () => {
    const w = merged()
    w.write(separate(w.get('Tomato')))
    expect(w.list()).toEqual(['Tomato 3', 'Tomatoes 400 g'])
    const g = merged()
    g.write({ ...g.get('Tomatoes'), deleted: true })
    expect(mainItemId(g.map, 'shop:tomato')).toBe('shop:tomato')
    expect(addToShopList('tomato', findShopItem(g.map, 'tomato'), 5).draft).toMatchObject({ title: 'Tomato', sameAs: null })
    const r = merged()
    r.write(...renameShopItem(r.get('Tomatoes'), 'Plum tomatoes', r.map))
    expect(mainItemId(r.map, 'shop:tomato')).toBe('shop:plum tomatoes')
    const back = merged()
    back.write(...renameShopItem(back.get('Tomatoes'), 'tomato', back.map))
    expect(back.get('Tomato')).toMatchObject({ title: 'Tomato', sameAs: null, deleted: false, aisle: 'Produce' })
    expect(back.get('Tomatoes').deleted).toBe(true)
    const onto = merged()
    onto.write(item('Passata', { quantity: '1' }))
    onto.write(...renameShopItem(onto.get('Passata'), 'tomato', onto.map))
    expect(onto.get('Tomatoes')).toMatchObject({ title: 'Tomatoes', quantity: '1', onList: true })
  })
  it('two devices that merged both ways agree', () => {
    const w = world([item('A', { sameAs: 'shop:b' }), item('B', { sameAs: 'shop:a' })])
    expect(['shop:a', 'shop:b'].map((id) => mainItemId(w.map, id))).toEqual(['shop:a', 'shop:a'])
  })
})

describe('review', () => {
  it('asks about the list and what is at home, not the cart', () => {
    const w = world([item('Onion', { quantity: '500 g' }), item('Rice', { onList: false, stock: '1 kg' }), item('Eggs', { inCart: true }), item('Salt', { onList: false }), item('Beer', { quantity: '6' })], '2 onion\n2 cups flour')
    const { request } = reviewAsk(w.map, w.needsOf(w.map))
    expect(request.items).toEqual([
      { title: 'Flour', amount: '2 cup', units: ['cup'], pack: '', size: true },
      { title: 'Beer', amount: '6', units: [''], pack: '', size: false },
      { title: 'Onion', amount: '500 g + 2', units: [''], pack: '', size: true },
      { title: 'Rice', amount: '1 kg', units: [], pack: '', size: false },
    ])
  })
  it('sizes make amounts add up, also in the next plan', () => {
    const w = world([item('Onion', { quantity: '500 g' }), item('Flour', { onList: false, stock: '1 kg' })], '2 onion\n2 cups flour\n2 tbsp oil')
    const lines = answer(w, { Onion: { ...onion, pack: '' }, Flour: { ...flour, pack: '1 kg' }, Oil: { unit: 'ml', base: 'ml', each: {}, pack: '500 ml' } })
    expect(lines.map((l) => previewLine(l, w.map, w.needsOf)).map((p) => [p!.title, p!.before[0]!.amount, p!.after, p!.sizes])).toEqual([
      ['Oil', '2 tbsp', '500 ml', ''],
      ['Flour', '2 cup', 'enough at home', '1 cup ≈ 125 g, 1 tbsp ≈ 8 g'],
      ['Onion', '500 g + 2', '6', '1 ≈ 125 g'],
    ])
    expect(apply(w, lines).skipped).toBe(0)
    expect(w.list()).toEqual(['Oil 500 ml', 'Onion 6'])
    expect(w.get('Onion').quantity).toBe('500 g') // as typed
    expect(w.get('Flour').pack).toBe('') // at home by weight
    expect(answer(w, {})).toEqual([]) // nothing left to review
    w.write(...tickCooked(w.ctx(), mealId('2026-12-20', 'dinner')))
    expect(w.get('Flour').stock).toBe('750 g')
  })
  it('bought and kept at home, they still add up', () => {
    const it_ = item('Onion', { quantity: '2', stock: '500 g', sizes: onion, inCart: true, buying: '2' })
    expect(checkOut(it_, new Set()).stock).toBe('6')
  })
  it('merges what is on the list and at home', () => {
    const w = world(
      [item('Tomatoes', { quantity: '2', addedAt: 7, timesBought: 3, note: 'ripe' }), item('Tomato', { onList: false, stock: '1', aisle: 'Produce', timesBought: 1 }), item('Plum', { onList: false, stock: '1' }), item('Plums', { onList: false, stock: '2' })],
      '3 tomato\n400 g tomatoes',
    )
    const lines = answer(w, { Tomatoes: { unit: '', base: 'g', each: { '': 100 }, pack: '' } }, [['Tomatoes', 'Tomato'], ['Plum', 'Plums'], ['Tomato', 'Plum']])
    expect(lines.map((l) => l.ids)).toEqual([['shop:tomatoes', 'shop:tomato']]) // only with something to buy, and once each
    expect(previewLine(lines[0]!, w.map, w.needsOf)).toEqual({
      before: [{ id: 'shop:tomatoes', title: 'Tomatoes', amount: '2 + 400 g' }, { id: 'shop:tomato', title: 'Tomato', amount: '2' }],
      title: 'Tomatoes', after: '8', sizes: '1 ≈ 100 g',
    })
    expect(previewLine(keepInLine(lines[0]!, 'shop:tomato'), w.map, w.needsOf)).toMatchObject({ title: 'Tomato', after: '8' })
    apply(w, lines)
    expect(w.list()).toEqual(['Tomatoes 8'])
    expect(w.get('Tomatoes')).toMatchObject({ quantity: '2', stock: '1', aisle: 'Produce', note: 'ripe', timesBought: 4, addedAt: 7 })
    expect(w.get('Tomato')).toMatchObject({ sameAs: 'shop:tomatoes', onList: false, stock: null, timesBought: 0 })
  })
  it('merges things only the meals want, without sizes if none came back', () => {
    const w = world([], '2 scallion\n100 g spring onion')
    const lines = answer(w, {}, [['Spring onion', 'Scallion']])
    expect(previewLine(lines[0]!, w.map, w.needsOf)!.after).toBe('2 + 100 g')
    apply(w, lines)
    expect(w.list()).toEqual(['Spring onion 2 + 100 g'])
    expect(w.get('Spring onion')).toMatchObject({ onList: false, createdAt: 5 })
  })
  it('leaves out what changed meanwhile', () => {
    const w = world([item('Tomatoes'), item('Tomato'), item('Onion', { quantity: '2 + 500 g' })])
    const lines = answer(w, { Onion: { ...onion, pack: '' } }, [['Tomatoes', 'Tomato']])
    w.write(item('Tomato', { inCart: true }))
    const r = applyReview(lines, w.map, w.needsOf, 5)
    expect(r.skipped).toBe(1)
    expect(r.drafts.map((d) => d.title)).toEqual(['Onion'])
  })
  it('corrected sizes count', () => {
    const w = world([item('Onion', { quantity: '2 + 500 g' })])
    const [line] = answer(w, { Onion: { ...onion, pack: '' } })
    const sizes = parseSizes('1 ≈ 100 g', line!.sizes)!
    expect(previewLine({ ...line!, sizes }, w.map, w.needsOf)!.after).toBe('7')
    expect(shopRow(item('Onion', { quantity: '2 + 500 g', sizes }), undefined)!.amount).toBe('7')
  })
})
