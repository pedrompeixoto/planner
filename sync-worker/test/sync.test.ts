import { wins, type AnyRecord, type SyncResponse, type Task } from '@planner/shared'
import { env, exports } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'

beforeEach(async () => {
  await env.DB.exec('DELETE FROM records')
})

const URL_ = 'https://sync.test/sync'

function post(body: unknown, token = 'test-token') {
  return exports.default.fetch(URL_, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

async function sync(deviceId: string, cursor: number, changes: AnyRecord[]): Promise<SyncResponse> {
  const res = await post({ deviceId, cursor, changes })
  expect(res.status).toBe(200)
  return res.json()
}

function task(id: string, p: Partial<Task> = {}): Task {
  return {
    type: 'task', id, updatedAt: 1000, deviceId: 'A', deleted: false,
    title: id, notes: '', parentId: null, done: false, completedAt: null,
    sortKey: 'a0', tags: [], createdAt: 1000, ...p,
  }
}

describe('auth and validation', () => {
  it('rejects a wrong or missing token', async () => {
    expect((await post({ deviceId: 'A', cursor: 0, changes: [] }, 'nope')).status).toBe(401)
    const res = await exports.default.fetch(URL_, { method: 'POST', body: '{}' })
    expect(res.status).toBe(401)
  })

  it('rejects bad bodies', async () => {
    expect((await post({ deviceId: 'A', cursor: -1, changes: [] })).status).toBe(400)
    expect((await post({ deviceId: 'A', cursor: 0, changes: [{ type: 'nope', id: 'x' }] })).status).toBe(400)
    expect((await post({ deviceId: 'A', cursor: 0, changes: [{ ...task('x'), updatedAt: '1' }] })).status).toBe(400)
    const many = Array.from({ length: 501 }, (_, i) => task(`t${i}`))
    expect((await post({ deviceId: 'A', cursor: 0, changes: many })).status).toBe(413)
  })

  it('answers CORS preflight and health', async () => {
    const pre = await exports.default.fetch(URL_, { method: 'OPTIONS' })
    expect(pre.status).toBe(204)
    expect(pre.headers.get('Access-Control-Allow-Headers')).toContain('Authorization')
    expect((await exports.default.fetch('https://sync.test/health')).status).toBe(200)
    expect((await exports.default.fetch('https://sync.test/nope')).status).toBe(404)
  })
})

describe('sync', () => {
  it('pushes, pulls and skips echoes', async () => {
    const a = await sync('A', 0, [task('t1'), task('t2')])
    expect(a.changes).toEqual([])
    expect(a.cursor).toBe(2)
    expect(a.more).toBe(false)
    expect(typeof a.serverTime).toBe('number')

    const b = await sync('B', 0, [])
    expect(b.changes.map((r) => r.id)).toEqual(['t1', 't2'])
    expect(b.cursor).toBe(2)
    expect((await sync('B', b.cursor, [])).changes).toEqual([])
  })

  it('relays shopping items; two devices adding "milk" converge on one record', async () => {
    const milk = (deviceId: string, updatedAt: number, quantity: string) => ({
      type: 'shopItem', id: 'shop:milk', updatedAt, deviceId, deleted: false, title: 'Milk', quantity,
      aisle: '', note: '', onList: true, inCart: false, cartedAt: null, timesBought: 0, addedAt: updatedAt, createdAt: updatedAt,
    }) as AnyRecord
    await sync('A', 0, [milk('A', 1000, '1')])
    await sync('B', 0, [milk('B', 2000, '2')])
    const c = await sync('C', 0, [])
    expect(c.changes).toEqual([expect.objectContaining({ type: 'shopItem', id: 'shop:milk', quantity: '2' })])
  })

  it('relays recipes and meals', async () => {
    const envelope = { updatedAt: 1000, deviceId: 'A', deleted: false }
    const recipe = { ...envelope, type: 'recipe', id: 'r1', title: 'Lasagne', slots: ['dinner'], ingredients: '250 g pasta', steps: '', createdAt: 1 }
    const meal = {
      ...envelope, type: 'meal', id: 'meal:2026-12-21:dinner', date: '2026-12-21', slot: 'dinner', kind: 'cook', recipeId: 'r1',
      title: 'Lasagne', note: '', chosen: false, listed: { recipeId: 'r1', doses: 1 },
    }
    await sync('A', 0, [recipe, meal] as AnyRecord[])
    expect((await sync('B', 0, [])).changes).toEqual([recipe, meal])
  })

  it('last write wins; the loser gets the winner back', async () => {
    await sync('A', 0, [task('t', { title: 'new', updatedAt: 2000 })])
    const res = await sync('B', 0, [task('t', { title: 'old', updatedAt: 1500, deviceId: 'B' })])
    expect(res.changes).toHaveLength(1)
    expect((res.changes[0] as Task).title).toBe('new')
  })

  it('breaks updatedAt ties by the larger deviceId', async () => {
    await sync('A', 0, [task('t', { title: 'from A', deviceId: 'A' })])
    await sync('B', 0, [task('t', { title: 'from B', deviceId: 'B' })])
    await sync('A', 0, [task('t', { title: 'from A again', deviceId: 'A' })])
    const res = await sync('C', 0, [])
    expect((res.changes[0] as Task).title).toBe('from B')
  })

  it('syncs tombstones', async () => {
    const a = await sync('A', 0, [task('t')])
    await sync('A', a.cursor, [task('t', { deleted: true, updatedAt: 2000 })])
    const res = await sync('B', 0, [])
    expect(res.changes.map((r) => [r.id, r.deleted])).toEqual([['t', true]])
  })

  it('pages pulls 500 at a time', async () => {
    for (let b = 0; b < 3; b++) {
      await sync('A', 0, Array.from({ length: 400 }, (_, i) => task(`t${b}-${i}`)))
    }
    const seen = new Set<string>()
    let cursor = 0
    let calls = 0
    for (;;) {
      const res = await sync('B', cursor, [])
      calls++
      for (const r of res.changes) seen.add(r.id)
      cursor = res.cursor
      if (!res.more) break
    }
    expect(seen.size).toBe(1200)
    expect(calls).toBe(3)
  })
})

/** A minimal device: local store + outbox + the client LWW rule from the spec. */
class Device {
  store = new Map<string, AnyRecord>()
  outbox = new Set<string>()
  cursor = 0
  constructor(readonly id: string) {}

  write(r: AnyRecord) {
    this.store.set(r.id, { ...r, deviceId: this.id })
    this.outbox.add(r.id)
  }

  async sync() {
    let changes = [...this.outbox].map((id) => this.store.get(id)!)
    for (;;) {
      const res = await sync(this.id, this.cursor, changes)
      this.outbox.clear()
      changes = []
      for (const r of res.changes) {
        const local = this.store.get(r.id)
        if (wins(r, local)) this.store.set(r.id, r)
      }
      this.cursor = res.cursor
      if (!res.more) break
    }
  }
}

describe('two devices', () => {
  it('converge after concurrent offline edits', async () => {
    const phone = new Device('phone')
    const web = new Device('web')
    phone.write(task('shared', { title: 'v1', updatedAt: 1000 }))
    await phone.sync()
    await web.sync()
    expect(web.store.get('shared')).toMatchObject({ title: 'v1' })

    // both offline
    phone.write(task('shared', { title: 'phone edit', updatedAt: 3000 }))
    phone.write(task('p-only', { updatedAt: 3000 }))
    web.write(task('shared', { title: 'web edit', updatedAt: 2000 }))
    web.write(task('w-only', { updatedAt: 2500 }))
    web.write(task('w-deleted', { updatedAt: 2600, deleted: true }))

    await web.sync()
    await phone.sync()
    await web.sync()

    const snapshot = (d: Device) => [...d.store.values()].sort((a, b) => (a.id < b.id ? -1 : 1))
    expect(snapshot(phone)).toEqual(snapshot(web))
    expect(phone.store.get('shared')).toMatchObject({ title: 'phone edit' })
    expect(phone.store.get('w-deleted')?.deleted).toBe(true)
  })
})
