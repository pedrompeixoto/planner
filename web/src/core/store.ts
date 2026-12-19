// In-memory store. Every read and write hits memory; IndexedDB is written a few ms
// later in one transaction, and changed records are queued in the outbox for sync.
// Solid tracks one version signal per record type: a write bumps it and every
// memo over that type recomputes (cheap: a few thousand records at most).

import { isRecordType, RECORD_TYPES, wins, type AnyRecord, type RecordByType, type RecordType } from '@planner/shared'
import { batch, createSignal, type Accessor, type Setter } from 'solid-js'
import { now } from './clock'
import type { PlannerDB } from './idb'

export type Key = string
export const keyOf = (type: RecordType, id: string): Key => `${type}/${id}`

/** A record before it gets its envelope stamped. */
export type Draft<T extends AnyRecord = AnyRecord> = T extends AnyRecord
  ? Omit<T, 'updatedAt' | 'deviceId'> & Partial<Pick<T, 'updatedAt' | 'deviceId'>>
  : never

interface Step {
  label: string
  before: (AnyRecord | null)[]
  after: AnyRecord[]
}

const UNDO_LIMIT = 300
const FLUSH_DELAY = 30

export class Store {
  private maps = {} as { [T in RecordType]: Map<string, RecordByType[T]> }
  private sigs = {} as Record<RecordType, [Accessor<number>, Setter<number>]>
  private outbox = new Set<Key>()
  private dirty = new Map<Key, AnyRecord>()
  private outboxDirty = new Map<Key, boolean>()
  private flushTimer: ReturnType<typeof setTimeout> | undefined
  private flushing: Promise<void> = Promise.resolve()
  private undoStack: Step[] = []
  private redoStack: Step[] = []
  private writeListeners: (() => void)[] = []

  constructor(
    readonly db: PlannerDB,
    readonly deviceId: string,
  ) {
    for (const t of RECORD_TYPES) {
      ;(this.maps as Record<RecordType, Map<string, AnyRecord>>)[t] = new Map()
      this.sigs[t] = createSignal(0, { equals: false })
    }
  }

  async load(): Promise<void> {
    const [records, outbox] = await Promise.all([this.db.records.toArray(), this.db.outbox.toArray()])
    batch(() => {
      // a record of a type this version doesn't know (written by a newer one) is left alone
      for (const r of records) if (isRecordType(r.type)) this.rawMap(r.type).set(r.id, r)
      for (const o of outbox) this.outbox.add(o.key)
      for (const t of RECORD_TYPES) this.sigs[t][1](0)
    })
  }

  // ---- reads -----------------------------------------------------------------

  private rawMap(type: RecordType): Map<string, AnyRecord> {
    return this.maps[type] as Map<string, AnyRecord>
  }

  /** All records of a type, including tombstones. Tracked. */
  map<T extends RecordType>(type: T): ReadonlyMap<string, RecordByType[T]> {
    this.sigs[type][0]()
    return this.maps[type]
  }

  /** Tracked lookup. */
  get<T extends RecordType>(type: T, id: string): RecordByType[T] | undefined {
    this.sigs[type][0]()
    return this.maps[type].get(id)
  }

  /** Untracked lookup. */
  peek<T extends RecordType>(type: T, id: string): RecordByType[T] | undefined {
    return this.maps[type].get(id)
  }

  /** Live (non-deleted) records of a type. Tracked. */
  live<T extends RecordType>(type: T): RecordByType[T][] {
    const out: RecordByType[T][] = []
    for (const r of this.map(type).values()) if (!r.deleted) out.push(r)
    return out
  }

  // ---- local writes ------------------------------------------------------------

  /** Writes records as one undo step. Returns the stamped records. */
  commit(drafts: Draft[], label = 'change'): AnyRecord[] {
    if (drafts.length === 0) return []
    const before = drafts.map((d) => this.peek(d.type, d.id) ?? null)
    const after = this.writeLocal(drafts)
    this.undoStack.push({ label, before, after })
    if (this.undoStack.length > UNDO_LIMIT) this.undoStack.shift()
    this.redoStack.length = 0
    return after
  }

  /** Writes without recording an undo step (sync bookkeeping, settings). */
  writeLocal(drafts: Draft[]): AnyRecord[] {
    const t = now()
    const out: AnyRecord[] = []
    batch(() => {
      for (const d of drafts) {
        const prev = this.peek(d.type, d.id)
        // never go backwards in time for a record (clock offset may have shifted)
        const updatedAt = Math.max(t, prev ? prev.updatedAt + 1 : 0)
        const r = { ...d, updatedAt, deviceId: this.deviceId } as AnyRecord
        this.put(r)
        const key = keyOf(r.type, r.id)
        this.outbox.add(key)
        this.outboxDirty.set(key, true)
        out.push(r)
      }
    })
    this.scheduleFlush()
    for (const l of this.writeListeners) l()
    return out
  }

  private put(r: AnyRecord) {
    this.rawMap(r.type).set(r.id, r)
    this.dirty.set(keyOf(r.type, r.id), r)
    this.sigs[r.type][1](0)
  }

  onLocalWrite(fn: () => void): () => void {
    this.writeListeners.push(fn)
    return () => {
      this.writeListeners = this.writeListeners.filter((l) => l !== fn)
    }
  }

  // ---- undo / redo -----------------------------------------------------------

  undo(): string | null {
    const step = this.undoStack.pop()
    if (!step) return null
    this.writeLocal(step.before.map((b, i) => b ?? { ...step.after[i]!, deleted: true }))
    this.redoStack.push(step)
    return step.label
  }

  redo(): string | null {
    const step = this.redoStack.pop()
    if (!step) return null
    this.writeLocal(step.after)
    this.undoStack.push(step)
    return step.label
  }

  // ---- sync ------------------------------------------------------------------

  /** Records waiting to be pushed. */
  pending(): AnyRecord[] {
    const out: AnyRecord[] = []
    for (const key of this.outbox) {
      const slash = key.indexOf('/')
      const r = this.peek(key.slice(0, slash) as RecordType, key.slice(slash + 1))
      if (r) out.push(r)
      else this.dropOutbox(key)
    }
    return out
  }

  get pendingCount() {
    return this.outbox.size
  }

  /** The server has these versions: clear them from the outbox unless edited since. */
  acknowledge(sent: readonly AnyRecord[]) {
    for (const s of sent) {
      const cur = this.peek(s.type, s.id)
      if (!cur || (cur.updatedAt === s.updatedAt && cur.deviceId === s.deviceId)) this.dropOutbox(keyOf(s.type, s.id))
    }
    this.scheduleFlush()
  }

  /** Queues records for push as they are (no new timestamp), e.g. after an import. */
  enqueue(records: readonly AnyRecord[]) {
    for (const r of records) {
      const key = keyOf(r.type, r.id)
      this.outbox.add(key)
      this.outboxDirty.set(key, true)
    }
    this.scheduleFlush()
    for (const l of this.writeListeners) l()
  }

  private dropOutbox(key: Key) {
    if (this.outbox.delete(key)) this.outboxDirty.set(key, false)
  }

  /** Applies pulled records with LWW. Returns how many changed the local store. */
  applyRemote(records: readonly AnyRecord[]): number {
    let n = 0
    batch(() => {
      for (const r of records) {
        // from a newer app version: skip it rather than fail the whole pull
        if (!isRecordType(r.type)) continue
        const local = this.peek(r.type, r.id)
        if (!wins(r, local)) continue
        this.put(r)
        this.dropOutbox(keyOf(r.type, r.id))
        n++
      }
    })
    if (n) this.scheduleFlush()
    return n
  }

  // ---- persistence -------------------------------------------------------------

  private scheduleFlush() {
    if (this.flushTimer !== undefined) return
    this.flushTimer = setTimeout(() => void this.flush(), FLUSH_DELAY)
  }

  /** Writes pending changes to IndexedDB now. */
  flush(): Promise<void> {
    clearTimeout(this.flushTimer)
    this.flushTimer = undefined
    if (this.dirty.size === 0 && this.outboxDirty.size === 0) return this.flushing
    const records = [...this.dirty.values()]
    const add: { key: string }[] = []
    const del: string[] = []
    for (const [key, present] of this.outboxDirty) (present ? add.push({ key }) : del.push(key))
    this.dirty.clear()
    this.outboxDirty.clear()
    const db = this.db
    this.flushing = this.flushing
      .then(() =>
        db.transaction('rw', db.records, db.outbox, async () => {
          if (records.length) await db.records.bulkPut(records)
          if (add.length) await db.outbox.bulkPut(add)
          if (del.length) await db.outbox.bulkDelete(del)
        }),
      )
      .catch((e) => console.error('persist failed', e))
    return this.flushing
  }

  async getMeta<T>(k: string, fallback: T): Promise<T> {
    const row = await this.db.meta.get(k)
    return row ? (row.v as T) : fallback
  }

  setMeta(k: string, v: unknown): Promise<unknown> {
    return this.db.meta.put({ k, v })
  }
}
