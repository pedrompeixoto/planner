import { isEnvelope, type AnyRecord, type SyncResponse } from '@planner/shared'
import type { Env } from './env'
import { HttpError } from './http'

export const MAX_CHANGES = 500
export const PAGE_SIZE = 500
export const MAX_RECORD_BYTES = 64 * 1024

// LWW upsert: the update only happens when the incoming record wins
// (newer updatedAt, or equal and larger deviceId). RETURNING yields a row only
// when the record was written, so we know which changes were accepted.
const UPSERT = `
INSERT INTO records (type, id, data, updated_at, device_id, deleted, seq)
VALUES (?1, ?2, ?3, ?4, ?5, ?6, (SELECT COALESCE(MAX(seq), 0) + 1 FROM records))
ON CONFLICT (type, id) DO UPDATE SET
  data = excluded.data,
  updated_at = excluded.updated_at,
  device_id = excluded.device_id,
  deleted = excluded.deleted,
  seq = excluded.seq
WHERE excluded.updated_at > records.updated_at
   OR (excluded.updated_at = records.updated_at AND excluded.device_id > records.device_id)
RETURNING seq`

const PULL = `SELECT data, seq FROM records WHERE seq > ?1 ORDER BY seq LIMIT ?2`

interface ParsedRequest {
  deviceId: string
  cursor: number
  changes: { record: AnyRecord; json: string }[]
}

export function parseSyncRequest(body: unknown): ParsedRequest {
  if (typeof body !== 'object' || body === null) throw new HttpError(400, 'expected an object')
  const { deviceId, cursor, changes } = body as Record<string, unknown>
  if (typeof deviceId !== 'string' || !deviceId) throw new HttpError(400, 'deviceId is required')
  if (typeof cursor !== 'number' || !Number.isSafeInteger(cursor) || cursor < 0)
    throw new HttpError(400, 'cursor must be a non-negative integer')
  if (!Array.isArray(changes)) throw new HttpError(400, 'changes must be an array')
  if (changes.length > MAX_CHANGES) throw new HttpError(413, `at most ${MAX_CHANGES} changes per request`)
  const parsed = changes.map((r, i) => {
    if (!isEnvelope(r)) throw new HttpError(400, `changes[${i}] is not a valid record`)
    const json = JSON.stringify(r)
    if (json.length > MAX_RECORD_BYTES) throw new HttpError(413, `changes[${i}] is too large`)
    return { record: r as AnyRecord, json }
  })
  return { deviceId, cursor, changes: parsed }
}

export async function sync(env: Env, req: ParsedRequest): Promise<SyncResponse> {
  const upsert = env.DB.prepare(UPSERT)
  const stmts = req.changes.map(({ record: r, json }) =>
    upsert.bind(r.type, r.id, json, r.updatedAt, r.deviceId, r.deleted ? 1 : 0),
  )
  // Pull in the same batch: one transaction, so the cursor can't skip a write.
  stmts.push(env.DB.prepare(PULL).bind(req.cursor, PAGE_SIZE + 1))
  const results = await env.DB.batch<{ seq: number; data: string }>(stmts)

  const accepted = new Set<number>()
  for (let i = 0; i < req.changes.length; i++) {
    for (const row of results[i]!.results) accepted.add(row.seq)
  }
  const rows = results[results.length - 1]!.results
  const more = rows.length > PAGE_SIZE
  const page = more ? rows.slice(0, PAGE_SIZE) : rows

  const changes: AnyRecord[] = []
  for (const row of page) if (!accepted.has(row.seq)) changes.push(JSON.parse(row.data) as AnyRecord)
  const cursor = page.length ? page[page.length - 1]!.seq : req.cursor

  return { cursor, changes, more, serverTime: Date.now() }
}
