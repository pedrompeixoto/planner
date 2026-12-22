import { describe, expect, it } from 'vitest'
import {
  addToShopList,
  clearCart,
  describeShopInput,
  normalizeShopName,
  parseShopInput,
  renameShopItem,
  shopAisles,
  shopItemId,
  shopView,
  staleCart,
  suggestShopItems,
  toggleCart,
  uncheckAll,
} from '../src/shop'
import type { ShopItem } from '../src/types'

// Same cases as android/.../core/ShopTest.kt

function shop(title: string, p: Partial<ShopItem> = {}): ShopItem {
  return {
    type: 'shopItem',
    id: shopItemId(title),
    updatedAt: 1,
    deviceId: 'd',
    deleted: false,
    title,
    quantity: '',
    aisle: '',
    note: '',
    onList: true,
    inCart: false,
    cartedAt: null,
    timesBought: 0,
    addedAt: 1,
    createdAt: 1,
    ...p,
  }
}
const titles = (xs: { title: string }[]) => xs.map((x) => x.title)

describe('parseShopInput', () => {
  it.each([
    ['milk', 'Milk', null, null],
    ['2 milk', 'Milk', '2', null],
    ['500g flour', 'Flour', '500 g', null],
    ['500 G flour', 'Flour', '500 g', null],
    ['1,5 l water', 'Water', '1,5 l', null],
    ['3x eggs', 'Eggs', '3', null],
    ['batteries AA #hardware', 'Batteries AA', null, 'Hardware'],
    ['#frozen-food 2 peas', 'Peas', '2', 'Frozen food'],
    ['7up', '7up', null, null],
    ['  greek   yogurt ', 'Greek yogurt', null, null],
    ['2', '2', null, null],
    ['500g, flour', 'Flour', '500 g', null],
    ['1,5 l, water', 'Water', '1,5 l', null],
    ['2,milk', 'Milk', '2', null],
    ['2 cans, peeled  tomatoes #tins', 'Peeled tomatoes', '2 cans', 'Tins'],
    ['a pinch, salt', 'Salt', 'a pinch', null],
    ['Tomatoes, 2 Cans', 'Tomatoes', '2 cans', null],
    ['flour,500g', 'Flour', '500 g', null],
    ['chicken, diced', 'Chicken, diced', null, null],
    ['500 g chicken, diced', 'Chicken, diced', '500 g', null],
    ['7up, lemon', '7up, lemon', null, null],
    ['milk,', 'Milk,', null, null],
  ])('%s', (text, title, quantity, aisle) => {
    expect(parseShopInput(text)).toEqual({ title, quantity, aisle })
  })
})

describe('ids', () => {
  it('same name in any case, accents or spacing is the same item', () => {
    expect(normalizeShopName('  Crème  Fraîche ')).toBe('creme fraiche')
    expect(shopItemId('Crème fraîche')).toBe(shopItemId('creme FRAICHE'))
    expect(shopItemId('Milk')).toBe('shop:milk')
  })
  it('stays under the envelope limit', () => {
    expect(shopItemId('x'.repeat(500)).length).toBeLessThanOrEqual(200)
  })
})

describe('shopView', () => {
  const items = [
    shop('Milk', { aisle: 'Dairy', addedAt: 3 }),
    shop('Bananas', { aisle: 'Produce', addedAt: 1 }),
    shop('Yogurt', { aisle: 'dairy', addedAt: 2 }),
    shop('Batteries', { addedAt: 1 }),
    shop('Bread', { inCart: true, cartedAt: 20 }),
    shop('Eggs', { inCart: true, cartedAt: 10 }),
    shop('Salt', { onList: false }),
    shop('Gone', { deleted: true }),
  ]
  const v = shopView(items)
  it('groups by aisle (case-insensitive), alphabetical, Other last, oldest first', () => {
    expect(v.aisles.map((a) => a.name)).toEqual(['Dairy', 'Produce', ''])
    expect(titles(v.aisles[0]!.items)).toEqual(['Yogurt', 'Milk'])
  })
  it('cart in the order things went in; known and deleted items hidden', () => {
    expect(titles(v.cart)).toEqual(['Eggs', 'Bread'])
    expect(v.toBuy).toBe(4)
  })
  it('aisles for the picker', () => {
    expect(shopAisles(items)).toEqual(['Dairy', 'Produce'])
  })
})

describe('suggestShopItems', () => {
  const items = [
    shop('Milk', { onList: false, timesBought: 2 }),
    shop('Mints', { onList: false, timesBought: 9 }),
    shop('Oat milk', { onList: false, timesBought: 20 }),
    shop('Mince', { onList: true }),
    shop('Mixed nuts', { onList: false, deleted: true }),
  ]
  it('name prefix first, then word prefix, most bought first; not what is on the list', () => {
    expect(titles(suggestShopItems(items, 'mi'))).toEqual(['Mints', 'Milk', 'Oat milk'])
  })
  it('ignores quantity and aisle, and the exact name', () => {
    expect(titles(suggestShopItems(items, '2 mil #x'))).toEqual(['Milk', 'Oat milk'])
    expect(titles(suggestShopItems(items, 'milk'))).toEqual(['Oat milk'])
    expect(suggestShopItems(items, '  ')).toEqual([])
  })
})

describe('addToShopList', () => {
  it('a new item', () => {
    const r = addToShopList('2 milk #dairy', undefined, 50)
    expect(r.already).toBe(false)
    expect(r.draft).toMatchObject({ id: 'shop:milk', title: 'Milk', quantity: '2', aisle: 'Dairy', onList: true, addedAt: 50, timesBought: 0 })
  })
  it('a known item comes back with its aisle, quantity and note', () => {
    const known = shop('Milk', { onList: false, aisle: 'Dairy', quantity: '2', note: 'lactose-free', timesBought: 4 })
    expect(addToShopList('milk', known, 50).draft).toMatchObject({ onList: true, aisle: 'Dairy', quantity: '2', note: 'lactose-free', timesBought: 4, addedAt: 50 })
    expect(addToShopList('3 milk', known, 50).draft).toMatchObject({ quantity: '3' })
  })
  it('already on the list: no duplicate, a typed quantity updates it', () => {
    const on = shop('Milk', { quantity: '1' })
    expect(addToShopList('milk', on, 50)).toMatchObject({ already: true, draft: null })
    expect(addToShopList('2 milk', on, 50)).toMatchObject({ already: true, draft: { quantity: '2', addedAt: 1 } })
  })
  it('a forgotten item starts fresh', () => {
    const gone = shop('Milk', { deleted: true, onList: false, timesBought: 7, aisle: 'Dairy' })
    expect(addToShopList('milk', gone, 50).draft).toMatchObject({ deleted: false, timesBought: 0, aisle: '' })
  })
  it('nothing typed', () => {
    expect(addToShopList('  #dairy ', undefined, 50).draft).toBeNull()
  })
})

describe('cart', () => {
  it('toggle in and out', () => {
    const a = shop('Milk')
    const inCart = toggleCart(a, 9)
    expect(inCart).toMatchObject({ inCart: true, cartedAt: 9 })
    expect(toggleCart({ ...a, ...inCart }, 10)).toMatchObject({ inCart: false, cartedAt: null })
  })
  it('clear: bought items leave the list and count', () => {
    const items = [shop('Milk', { inCart: true, cartedAt: 5, timesBought: 1 }), shop('Eggs')]
    expect(clearCart(items, new Set())).toEqual([expect.objectContaining({ title: 'Milk', onList: false, inCart: false, timesBought: 2 })])
  })
  it('empties itself at the end of the day', () => {
    const items = [shop('Old', { inCart: true, cartedAt: 99 }), shop('New', { inCart: true, cartedAt: 100 })]
    expect(titles(staleCart(items, 100, new Set()))).toEqual(['Old'])
  })
  it('uncheck all', () => {
    expect(uncheckAll([shop('Milk', { inCart: true, cartedAt: 5 })])).toEqual([expect.objectContaining({ inCart: false, cartedAt: null, onList: true })])
  })
})

describe('renameShopItem', () => {
  it('only the spelling: same record', () => {
    const a = shop('Milk')
    expect(renameShopItem(a, 'MILK', new Map())).toEqual([{ ...a, title: 'MILK' }])
    expect(renameShopItem(a, 'Milk', new Map())).toEqual([])
  })
  it('a new name: new record, old one tombstoned', () => {
    const a = shop('Milk', { aisle: 'Dairy', timesBought: 3 })
    const [n, old] = renameShopItem(a, 'oat milk', new Map())
    expect(n).toMatchObject({ id: 'shop:oat milk', title: 'Oat milk', aisle: 'Dairy', timesBought: 3, deleted: false })
    expect(old).toMatchObject({ id: 'shop:milk', deleted: true })
  })
  it('onto a known item: merged', () => {
    const a = shop('Milk', { quantity: '2', timesBought: 3 })
    const t = shop('Oat milk', { onList: false, aisle: 'Dairy', timesBought: 4 })
    const [m] = renameShopItem(a, 'Oat milk', new Map([[t.id, t]]))
    expect(m).toMatchObject({ id: 'shop:oat milk', onList: true, quantity: '2', aisle: 'Dairy', timesBought: 7 })
  })
})

describe('describeShopInput', () => {
  it('shows what will be added, with what is remembered', () => {
    expect(describeShopInput('2 milk #dairy')).toBe('🛒 Milk · 2 · Dairy')
    expect(describeShopInput('milk', shop('Milk', { aisle: 'Dairy', quantity: '1 l' }))).toBe('🛒 Milk · 1 l · Dairy')
    expect(describeShopInput('')).toBe('')
  })
})
