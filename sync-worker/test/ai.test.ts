import type { ReviewRequestItem } from '@planner/shared'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import worker from '../src/index'

/** Asks the worker with a fake model that gives these answers in turn (or fails with one). */
let token = 'test-token'
async function ask(path: string, body: unknown, ...responses: unknown[]) {
  const prompts: string[] = []
  const AI = {
    run: async (_model: string, input: { messages: { content: string }[] }) => {
      const response = responses[prompts.length]
      prompts.push(input.messages[1]!.content)
      if (response instanceof Error) throw response
      return { response }
    },
  }
  const req = new Request('https://sync.test' + path, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: JSON.stringify(body) })
  const res = await worker.fetch(req as Parameters<typeof worker.fetch>[0], { ...env, AI } as never)
  return { status: res.status, body: (await res.json()) as Record<string, unknown>, prompts }
}
const thing = (title: string, p: Partial<ReviewRequestItem> = {}): ReviewRequestItem => ({ title, amount: '', units: [], pack: '', size: false, ...p })
/** An answer per item, next to its name. */
const each = (items: string[], key: string, answers: unknown[]) => Object.fromEntries(answers.map((a, i) => [i + 1, { item: items[i] ?? '?', [key]: a }]))

describe('/aisles', () => {
  const body = { items: ['Milk', 'Rice', 'Pasta', 'Xyzzy', 'Soap'], aisles: ['Dairy'] }
  const aisles = (...answers: unknown[]) => each(body.items, 'aisle', answers)
  it('gives an aisle per item, one in use or a standard one, and drops the rest', async () => {
    const r = await ask('/aisles', body, { language: 'English', ...aisles('Dairy', 'Pantry', 'Pasta things', 'Other', 7, 'Meat') })
    expect(r.body).toEqual({ aisles: ['Dairy', 'Pantry', null, null, null] })
    expect(r.prompts[0]).toContain('["Dairy"]')
  })
  it('names new aisles in the language of the list, unless that one is in use', async () => {
    const pt = { items: ['Leite', 'Arroz', 'Pão'], aisles: ['mercearia', 'Frescos'] }
    const answer = { language: 'Portuguese', ...each(pt.items, 'aisle', ['Frescos', 'Pantry', 'Bakery']) }
    expect((await ask('/aisles', pt, answer)).body).toEqual({ aisles: ['Frescos', 'mercearia', 'Padaria'] })
  })
  it('drops an answer that is next to another item, and reads one that came as text', async () => {
    const answer = { 1: { item: 'milk ', aisle: 'Dairy' }, 2: { item: 'Pasta', aisle: 'Pantry' } }
    expect((await ask('/aisles', body, JSON.stringify(answer))).body).toEqual({ aisles: ['Dairy', null, null, null, null] })
  })
  it('needs the token and a readable request, before asking the AI', async () => {
    token = 'nope'
    expect(await ask('/aisles', body, {})).toMatchObject({ status: 401, prompts: [] })
    token = 'test-token'
    for (const bad of [null, {}, { items: ['a'] }, { items: [1], aisles: [] }, { items: Array(101).fill('a'), aisles: [] }])
      expect(await ask('/aisles', bad, {}), JSON.stringify(bad)).toMatchObject({ status: 400, prompts: [] })
    expect(await ask('/aisles', { items: [], aisles: [] }, {})).toMatchObject({ status: 200, body: { aisles: [] }, prompts: [] })
  })
  it('says when the limit is reached or the answer is unusable', async () => {
    const limit = new Error('3036: You have used up your daily free allocation of 10,000 neurons')
    expect(await ask('/aisles', body, limit)).toMatchObject({ status: 429 })
    expect(await ask('/aisles', body, new Error("5024: JSON Mode couldn't be met"))).toMatchObject({ status: 502 })
    expect(await ask('/aisles', body, '{"1":"Da')).toMatchObject({ status: 502 })
    expect(await ask('/aisles', body, undefined)).toMatchObject({ status: 502 })
  })
})

describe('/review', () => {
  const items = [
    thing('Onion', { amount: '2 + 500 g', units: [''], size: true }),
    thing('Tomato', { amount: '3', units: [''] }),
    thing('Tomatoes', { amount: '2 cans', units: ['can'] }),
    thing('Oil', { amount: '2 tbsp', units: ['tbsp'], size: true }),
    thing('Egg', { amount: '6', units: [''] }),
    thing('Eggs', { amount: '2', units: [''] }),
    thing('Rice', { amount: '1 kg' }),
  ]
  const products = (xs: ReviewRequestItem[], ...answers: unknown[]) => each(xs.map((x) => x.title), 'product', answers)
  const names = products(items, 'onion', 'tomato', 'Tomato ', 'oil', 'egg', 'egg', 7)
  const size = (p: object) => ({ measure: 'g', units: {}, buy: 'g', pack: 0, ...p })
  it('merges what gets the same name, and sizes what needs it', async () => {
    const r = await ask('/review', { items }, names, {
      1: size({ units: { piece: 124.6, jar: 5 }, buy: 'piece' }),
      2: size({ units: { piece: 100, can: -3 }, buy: 'can' }),
      3: size({ measure: 'ml', units: { tbsp: 15 }, buy: 'tbsp', pack: 1000 }),
    })
    expect(r.body).toEqual({
      merge: [[1, 2], [4, 5]],
      sizes: [
        { base: 'g', each: { '': 125 }, unit: '', pack: '' },
        { base: 'g', each: { '': 100 }, unit: 'g', pack: '' }, // can't be bought in a can of unknown size
        null,
        { base: 'ml', each: { tbsp: 15 }, unit: 'ml', pack: '1 l' },
        null, null, null,
      ],
    })
    // the eggs add up as they are
    expect(r.prompts[1]).toBe('Products:\n1. "Onion", units: piece\n2. "Tomato", units: piece, can\n3. "Oil", units: tbsp')
  })
  it('asks only what it has to', async () => {
    expect((await ask('/review', { items: [items[4]!, items[6]!] }, products([items[4]!, items[6]!], 'egg', 'rice'))).prompts).toHaveLength(1)
    expect(await ask('/review', { items: [] }, {})).toMatchObject({ body: { merge: [], sizes: [] }, prompts: [] })
  })
  it('bad requests and answers', async () => {
    expect(await ask('/review', { items: [{ title: 'x' }] }, {})).toMatchObject({ status: 400, prompts: [] })
    expect(await ask('/review', { items }, 'sorry')).toMatchObject({ status: 502 })
    expect((await ask('/review', { items: items.slice(0, 2) }, {}, { 1: size({ measure: 'kg' }) })).body).toEqual({ merge: [], sizes: [null, null] })
  })
})
