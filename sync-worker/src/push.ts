// Web Push endpoints and the per-minute reminder cron (spec/sync-protocol.md "Web Push").

import {
  fireTimes,
  indexOccurrences,
  today,
  type AgendaItem,
  type FireTime,
  type Occurrence,
  type Reminder,
} from '@planner/shared'
import type { Env } from './env'
import { HttpError, json } from './http'
import { sendPush, type PushSubscriptionJSON, type Vapid } from './webpush'

const HOUR = 3_600_000
const KEEP_SENT = 7 * 24 * HOUR

export function vapidOf(env: Env): Vapid | null {
  if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_JWK) return null
  return {
    publicKey: env.VAPID_PUBLIC_KEY,
    privateJwk: env.VAPID_PRIVATE_JWK,
    subject: env.VAPID_SUBJECT || 'mailto:planner@example.invalid',
  }
}

function isSubscription(x: unknown): x is PushSubscriptionJSON {
  const s = x as PushSubscriptionJSON
  return (
    typeof s?.endpoint === 'string' &&
    s.endpoint.startsWith('https://') &&
    s.endpoint.length < 2000 &&
    typeof s.keys?.p256dh === 'string' &&
    typeof s.keys?.auth === 'string'
  )
}

export async function handlePush(path: string, req: Request, env: Env, body: unknown): Promise<Response> {
  if (path === '/push/key') {
    const v = vapidOf(env)
    if (!v) throw new HttpError(501, 'Web Push is not configured (VAPID keys missing)')
    return json({ key: v.publicKey })
  }
  if (req.method !== 'POST') throw new HttpError(405, 'method not allowed')
  if (path === '/push/subscribe') {
    const sub = (body as { subscription?: unknown })?.subscription
    if (!isSubscription(sub)) throw new HttpError(400, 'invalid subscription')
    await env.DB.prepare(
      'INSERT INTO push_subscriptions (endpoint, data, created_at) VALUES (?1, ?2, ?3) ON CONFLICT (endpoint) DO UPDATE SET data = excluded.data',
    )
      .bind(sub.endpoint, JSON.stringify({ endpoint: sub.endpoint, keys: sub.keys }), Date.now())
      .run()
    return json({ ok: true })
  }
  if (path === '/push/unsubscribe') {
    const endpoint = (body as { endpoint?: unknown })?.endpoint
    if (typeof endpoint !== 'string') throw new HttpError(400, 'endpoint is required')
    await env.DB.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?1').bind(endpoint).run()
    return json({ ok: true })
  }
  throw new HttpError(404, 'not found')
}

async function selectData<T>(db: D1Database, sql: string, ...params: unknown[]): Promise<T[]> {
  const r = await db.prepare(sql).bind(...params).all<{ data: string }>()
  return r.results.map((x) => JSON.parse(x.data) as T)
}

/** Runs `sql` with `ids` bound as ?1…?n, in chunks (D1 limits bound parameters). */
async function selectIn<T>(db: D1Database, sql: (placeholders: string) => string, ids: string[]): Promise<T[]> {
  const out: T[] = []
  for (let i = 0; i < ids.length; i += 90) {
    const chunk = ids.slice(i, i + 90)
    out.push(...(await selectData<T>(db, sql(chunk.map((_, k) => `?${k + 1}`).join(',')), ...chunk)))
  }
  return out
}

function describe(f: FireTime, r: Reminder) {
  const i = f.instance
  const when = i.start ? `${i.start}${i.end ? '–' + i.end : ''}` : 'Today'
  const lead = r.offsetMinutes ? `in ${r.offsetMinutes} min · ` : ''
  return { title: i.title, body: lead + when, tag: `${r.id}:${f.fireAt}`, date: i.date }
}

export interface CronResult {
  due: number
  sent: number
  removed: number
}

export async function runCron(env: Env, now = Date.now(), fetchFn: typeof fetch = fetch): Promise<CronResult> {
  const db = env.DB
  const result: CronResult = { due: 0, sent: 0, removed: 0 }
  await db.prepare('DELETE FROM push_sent WHERE fire_at < ?1').bind(now - KEEP_SENT).run()
  const vapid = vapidOf(env)
  if (!vapid) return result
  const subs = (await db.prepare('SELECT data FROM push_subscriptions').all<{ data: string }>()).results.map(
    (r) => JSON.parse(r.data) as PushSubscriptionJSON,
  )
  if (!subs.length) return result

  const reminders = (
    await selectData<Reminder>(db, "SELECT data FROM records WHERE type = 'reminder' AND deleted = 0")
  ).filter((r) => r.devices?.includes('web'))
  if (!reminders.length) return result

  const itemIds = [...new Set(reminders.map((r) => r.itemId))]
  const items = new Map(
    (
      await selectIn<AgendaItem>(db, (p) => `SELECT data FROM records WHERE type = 'agenda' AND id IN (${p})`, itemIds)
    ).map((i) => [i.id, i]),
  )
  const seriesIds = [...items.values()].filter((i) => i.repeat).map((i) => i.id)
  const occs = indexOccurrences(
    await selectIn<Occurrence>(
      db,
      (p) =>
        `SELECT data FROM records WHERE type = 'occurrence' AND deleted = 0 AND json_extract(data, '$.seriesId') IN (${p})`,
      seriesIds,
    ),
  )
  const tzRow = await selectData<{ value: unknown }>(
    db,
    "SELECT data FROM records WHERE type = 'setting' AND id = 'timeZone' AND deleted = 0",
  )
  const timeZone = typeof tzRow[0]?.value === 'string' ? tzRow[0].value : 'UTC'

  // window (now − 1h, now]: late cron runs still deliver; older ones are stale
  const from = now - HOUR
  const fromDate = today(timeZone, from)
  const toDate = today(timeZone, now)
  const due: { f: FireTime; r: Reminder }[] = []
  for (const r of reminders) {
    for (const f of fireTimes(r, items.get(r.itemId), occs.get(r.itemId), fromDate, toDate, from, now, timeZone)) {
      due.push({ f, r })
    }
  }
  result.due = due.length

  const gone = new Set<string>()
  for (const { f, r } of due) {
    // claim the send first, so overlapping cron runs never send twice
    const claimed = await db
      .prepare('INSERT OR IGNORE INTO push_sent (reminder_id, fire_at) VALUES (?1, ?2) RETURNING fire_at')
      .bind(r.id, f.fireAt)
      .all()
    if (!claimed.results.length) continue
    const payload = describe(f, r)
    const results = await Promise.all(
      subs.filter((s) => !gone.has(s.endpoint)).map((s) => sendPush(s, payload, vapid, { now, fetch: fetchFn }).catch(() => null)),
    )
    for (const x of results) {
      if (!x) continue
      if (x.gone) gone.add(x.endpoint)
      else if (x.status < 300) result.sent++
    }
  }
  for (const endpoint of gone) {
    await db.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?1').bind(endpoint).run()
    result.removed++
  }
  return result
}
