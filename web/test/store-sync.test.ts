import { wins, type AnyRecord, type SyncRequest, type SyncResponse, type Task } from '@planner/shared'
import { describe, expect, it, vi } from 'vitest'
import { PlannerDB } from '../src/core/idb'
import { Store, type Draft } from '../src/core/store'
import { SyncClient } from '../src/core/sync'

let dbn = 0
const newStore = (device = 'web-A') => new Store(new PlannerDB(`test-${++dbn}`), device)

function task(id: string, p: Partial<Task> = {}): Draft<Task> {
  return { type: 'task', id, deleted: false, title: id, notes: '', parentId: null, done: false,
    completedAt: null, sortKey: 'a0', tags: [], createdAt: 0, ...p }
}

/** In-memory version of the worker's /sync, same rules. */
function fakeServer() {
  const rows = new Map<string, { r: AnyRecord; seq: number }>()
  let seq = 0
  const fetch = vi.fn(async (_url: string, init: RequestInit) => {
    const req = JSON.parse(init.body as string) as SyncRequest
    const accepted = new Set<number>()
    for (const r of req.changes) {
      const k = `${r.type}/${r.id}`
      const cur = rows.get(k)
      if (wins(r, cur?.r)) {
        rows.set(k, { r, seq: ++seq })
        accepted.add(seq)
      }
    }
    const page = [...rows.values()].filter((x) => x.seq > req.cursor).sort((a, b) => a.seq - b.seq)
    const more = page.length > 500
    const sl = page.slice(0, 500)
    const res: SyncResponse = {
      cursor: sl.length ? sl[sl.length - 1]!.seq : req.cursor,
      changes: sl.filter((x) => !accepted.has(x.seq)).map((x) => x.r),
      more,
      serverTime: Date.now() + 60_000,
    }
    return new Response(JSON.stringify(res), { status: 200 })
  })
  return { rows, fetch: fetch as unknown as typeof globalThis.fetch }
}

describe('store', () => {
  it('writes to memory, persists, and reloads', async () => {
    const s = newStore()
    s.commit([task('t1')])
    expect(s.peek('task', 't1')?.title).toBe('t1')
    expect(s.pendingCount).toBe(1)
    await s.flush()

    const again = new Store(s.db, 'web-A')
    await again.load()
    expect(again.peek('task', 't1')?.deviceId).toBe('web-A')
    expect(again.pendingCount).toBe(1)
  })

  it('undo and redo write new versions', () => {
    const s = newStore()
    s.commit([task('t1')], 'add')
    s.commit([{ ...s.peek('task', 't1')!, title: 'renamed' }], 'rename')
    expect(s.undo()).toBe('rename')
    expect(s.peek('task', 't1')?.title).toBe('t1')
    expect(s.undo()).toBe('add')
    expect(s.peek('task', 't1')?.deleted).toBe(true)
    expect(s.redo()).toBe('add')
    expect(s.peek('task', 't1')?.deleted).toBe(false)
    expect(s.redo()).toBe('rename')
    expect(s.peek('task', 't1')?.title).toBe('renamed')
  })

  it('updatedAt never goes backwards for a record', () => {
    const s = newStore()
    s.applyRemote([{ ...task('t1'), updatedAt: Date.now() + 10_000_000, deviceId: 'x' } as Task])
    const [w] = s.commit([{ ...s.peek('task', 't1')!, title: 'mine' }])
    expect(w!.updatedAt).toBeGreaterThan(Date.now() + 10_000_000)
  })

  it('applyRemote uses LWW and keeps newer local edits', () => {
    const s = newStore()
    const [local] = s.commit([task('t1', { title: 'local' })])
    expect(s.applyRemote([{ ...local!, title: 'older', updatedAt: local!.updatedAt - 1, deviceId: 'z' } as Task])).toBe(0)
    expect(s.peek('task', 't1')?.title).toBe('local')
    expect(s.applyRemote([{ ...local!, title: 'newer', updatedAt: local!.updatedAt + 1 } as Task])).toBe(1)
    expect(s.peek('task', 't1')?.title).toBe('newer')
    expect(s.pendingCount).toBe(0)
  })
  it('skips records of a type it does not know (from a newer app version)', () => {
    const s = newStore()
    const future = { type: 'someday', id: 'x', updatedAt: 5, deviceId: 'z', deleted: false } as unknown as AnyRecord
    expect(s.applyRemote([future, { ...task('t2'), updatedAt: 5, deviceId: 'z' } as Task])).toBe(1)
    expect(s.peek('task', 't2')).toBeDefined()
  })
})

describe('sync client', () => {
  const opts = (fetch: typeof globalThis.fetch) => ({ url: () => 'https://x.test/', token: () => 'tok', fetch })

  it('pushes, pulls, and two stores converge', async () => {
    const server = fakeServer()
    const a = newStore('web-A')
    const b = newStore('web-B')
    const sa = new SyncClient(a, opts(server.fetch))
    const sb = new SyncClient(b, opts(server.fetch))

    a.commit([task('t1'), task('t2')])
    await sa.syncNow()
    expect(a.pendingCount).toBe(0)
    expect(server.rows.size).toBe(2)
    await sb.syncNow()
    expect(b.peek('task', 't1')?.title).toBe('t1')

    b.commit([{ ...b.peek('task', 't1')!, title: 'from B' }])
    a.commit([{ ...a.peek('task', 't2')!, deleted: true }])
    await sb.syncNow()
    await sa.syncNow()
    await sb.syncNow()
    const snap = (s: Store) => [...s.map('task').values()].map((r) => [r.id, r.title, r.deleted]).sort()
    expect(snap(a)).toEqual(snap(b))
    expect(a.peek('task', 't1')?.title).toBe('from B')
    expect(sa.status()).toBe('idle')
  })

  it('pushes large outboxes in batches and uses the server clock', async () => {
    const server = fakeServer()
    const a = newStore()
    a.commit(Array.from({ length: 450 }, (_, i) => task(`t${i}`)))
    await new SyncClient(a, opts(server.fetch)).syncNow()
    expect(server.rows.size).toBe(450)
    expect(server.fetch).toHaveBeenCalledTimes(3)
    const [w] = a.commit([task('late')])
    expect(w!.updatedAt).toBeGreaterThan(Date.now() + 50_000)
  })

  it('reports errors and keeps the outbox', async () => {
    const a = newStore()
    a.commit([task('t1')])
    const fail = vi.fn(async () => new Response('nope', { status: 401 })) as unknown as typeof fetch
    const c = new SyncClient(a, opts(fail))
    await c.syncNow()
    expect(c.status()).toBe('error')
    expect(c.error()).toContain('401')
    expect(a.pendingCount).toBe(1)
  })
})
