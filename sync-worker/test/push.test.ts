import { zonedToEpoch, type AgendaItem, type AnyRecord, type Reminder, type Setting } from '@planner/shared'
import { env, exports } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import { runCron } from '../src/push'
import { b64url, unb64url } from '../src/webpush'

const H = { Authorization: 'Bearer test-token', 'Content-Type': 'application/json' }
const post = (path: string, body: unknown) =>
  exports.default.fetch(`https://sync.test${path}`, { method: 'POST', headers: H, body: JSON.stringify(body) })

beforeEach(async () => {
  await env.DB.exec('DELETE FROM records; DELETE FROM push_subscriptions; DELETE FROM push_sent')
})

/** A fake browser subscription whose payloads we can decrypt. */
async function browserSub(endpoint: string) {
  const kp = (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])) as CryptoKeyPair
  const pub = new Uint8Array((await crypto.subtle.exportKey('raw', kp.publicKey)) as ArrayBuffer)
  const auth = crypto.getRandomValues(new Uint8Array(16))
  return { sub: { endpoint, keys: { p256dh: b64url(pub), auth: b64url(auth) } }, kp, pub, auth }
}

async function hmac(key: Uint8Array<ArrayBuffer>, data: Uint8Array<ArrayBuffer>) {
  const k = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, data))
}
const cat = (...p: Uint8Array[]) => {
  const o = new Uint8Array(p.reduce((n, x) => n + x.length, 0))
  let i = 0
  for (const x of p) (o.set(x, i), (i += x.length))
  return o
}
const te = new TextEncoder()

/** The user agent side of RFC 8291. */
async function decrypt(b: Awaited<ReturnType<typeof browserSub>>, body: Uint8Array<ArrayBuffer>) {
  const salt = body.slice(0, 16)
  const idlen = body[20]!
  const asPub = body.slice(21, 21 + idlen)
  const ct = body.slice(21 + idlen)
  const asKey = await crypto.subtle.importKey('raw', asPub, { name: 'ECDH', namedCurve: 'P-256' }, false, [])
  const secret = new Uint8Array(
    await crypto.subtle.deriveBits({ name: 'ECDH', public: asKey } as unknown as SubtleCryptoDeriveKeyAlgorithm, b.kp.privateKey, 256),
  )
  const prkKey = await hmac(b.auth, secret)
  const ikm = await hmac(prkKey, cat(te.encode('WebPush: info\0'), b.pub, asPub, new Uint8Array([1])))
  const prk = await hmac(salt, ikm)
  const cek = (await hmac(prk, cat(te.encode('Content-Encoding: aes128gcm\0'), new Uint8Array([1])))).slice(0, 16)
  const nonce = (await hmac(prk, cat(te.encode('Content-Encoding: nonce\0'), new Uint8Array([1])))).slice(0, 12)
  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['decrypt'])
  const pt = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: nonce }, key, ct))
  return JSON.parse(new TextDecoder().decode(pt.slice(0, pt.lastIndexOf(2))))
}

async function vapidEnv() {
  const kp = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign'])) as CryptoKeyPair
  const jwk = (await crypto.subtle.exportKey('jwk', kp.privateKey)) as JsonWebKey
  const pub = new Uint8Array((await crypto.subtle.exportKey('raw', kp.publicKey)) as ArrayBuffer)
  return { ...env, VAPID_PUBLIC_KEY: b64url(pub), VAPID_PRIVATE_JWK: JSON.stringify(jwk), VAPID_SUBJECT: 'mailto:t@example.invalid' }
}

const TZ = 'Europe/Lisbon'
const env0 = { type: '', updatedAt: 1, deviceId: 'web-A', deleted: false }
const meeting: AgendaItem = {
  ...env0, type: 'agenda', id: 'm1', date: '2026-07-14', start: '10:00', end: '11:00', title: 'Design review',
  notes: '', done: false, completedOn: null, rollover: true, taskId: null, sortKey: 'a0', repeat: null,
}
const reminder: Reminder = { ...env0, type: 'reminder', id: 'r1', itemId: 'm1', offsetMinutes: 15, atTime: null, devices: ['web'] }
const tz: Setting = { ...env0, type: 'setting', id: 'timeZone', value: TZ }

async function seed(records: AnyRecord[]) {
  const res = await post('/sync', { deviceId: 'web-A', cursor: 0, changes: records })
  expect(res.status).toBe(200)
}

describe('push endpoints', () => {
  it('needs auth, validates and stores subscriptions', async () => {
    const r = await exports.default.fetch('https://sync.test/push/subscribe', { method: 'POST', body: '{}' })
    expect(r.status).toBe(401)
    expect((await post('/push/subscribe', { subscription: { endpoint: 'http://x' } })).status).toBe(400)
    const b = await browserSub('https://push.example.net/a')
    expect((await post('/push/subscribe', { subscription: b.sub })).status).toBe(200)
    expect((await env.DB.prepare('SELECT COUNT(*) AS n FROM push_subscriptions').first<{ n: number }>())!.n).toBe(1)
    expect((await post('/push/unsubscribe', { endpoint: b.sub.endpoint })).status).toBe(200)
    expect((await env.DB.prepare('SELECT COUNT(*) AS n FROM push_subscriptions').first<{ n: number }>())!.n).toBe(0)
  })

  it('reports missing VAPID keys', async () => {
    const r = await exports.default.fetch('https://sync.test/push/key', { headers: H })
    expect(r.status).toBe(501)
  })
})

describe('reminder cron', () => {
  it('sends a due reminder once, encrypted, and drops dead subscriptions', async () => {
    const live = await browserSub('https://push.example.net/live')
    const dead = await browserSub('https://push.example.net/dead')
    await post('/push/subscribe', { subscription: live.sub })
    await post('/push/subscribe', { subscription: dead.sub })
    await seed([meeting, reminder, tz])

    const sent: { url: string; body: Uint8Array<ArrayBuffer>; headers: Headers }[] = []
    const fakeFetch = (async (url: string, init: RequestInit) => {
      sent.push({ url, body: new Uint8Array(init.body as ArrayBuffer), headers: new Headers(init.headers) })
      return new Response(null, { status: url.endsWith('dead') ? 410 : 201 })
    }) as unknown as typeof fetch
    const e = await vapidEnv()
    const due = zonedToEpoch('2026-07-14', '09:45', TZ)

    // a minute early: nothing
    expect(await runCron(e, due - 60_000, fakeFetch)).toEqual({ due: 0, sent: 0, removed: 0 })
    const r = await runCron(e, due + 30_000, fakeFetch)
    expect(r).toEqual({ due: 1, sent: 1, removed: 1 })
    const toLive = sent.find((s) => s.url.endsWith('live'))!
    expect(toLive.headers.get('Content-Encoding')).toBe('aes128gcm')
    expect(toLive.headers.get('Authorization')).toMatch(/^vapid t=.+\..+\..+, k=/)
    expect(await decrypt(live, toLive.body)).toMatchObject({ title: 'Design review', body: 'in 15 min · 10:00–11:00' })

    // the next minute: already sent; the dead subscription is gone
    sent.length = 0
    expect(await runCron(e, due + 90_000, fakeFetch)).toMatchObject({ due: 1, sent: 0 })
    expect(sent).toHaveLength(0)
    expect((await env.DB.prepare('SELECT COUNT(*) AS n FROM push_subscriptions').first<{ n: number }>())!.n).toBe(1)
  })

  it('skips done items, android-only reminders and stale times', async () => {
    const live = await browserSub('https://push.example.net/live')
    await post('/push/subscribe', { subscription: live.sub })
    let calls = 0
    const fakeFetch = (async () => (calls++, new Response(null, { status: 201 }))) as unknown as typeof fetch
    const e = await vapidEnv()
    const due = zonedToEpoch('2026-07-14', '09:45', TZ)

    await seed([{ ...meeting, done: true }, reminder, tz])
    expect((await runCron(e, due + 1000, fakeFetch)).due).toBe(0)
    await seed([{ ...meeting, updatedAt: 2 }, { ...reminder, devices: ['android'], updatedAt: 2 }])
    expect((await runCron(e, due + 1000, fakeFetch)).due).toBe(0)
    await seed([{ ...reminder, updatedAt: 3 }])
    expect((await runCron(e, due + 2 * 3_600_000, fakeFetch)).due).toBe(0) // more than 1 h late
    expect(calls).toBe(0)
  })

  it('reminds on each occurrence of a repeating event', async () => {
    const live = await browserSub('https://push.example.net/live')
    await post('/push/subscribe', { subscription: live.sub })
    const fakeFetch = (async () => new Response(null, { status: 201 })) as unknown as typeof fetch
    const e = await vapidEnv()
    const series = { ...meeting, date: '2026-07-01', repeat: { freq: 'daily', interval: 1, weekdays: [], monthMode: 'dayOfMonth', until: null, count: null } } as AgendaItem
    await seed([series, { ...reminder, offsetMinutes: 0 }, tz])
    expect((await runCron(e, zonedToEpoch('2026-07-20', '10:00', TZ), fakeFetch)).sent).toBe(1)
    expect((await runCron(e, zonedToEpoch('2026-07-21', '10:00', TZ), fakeFetch)).sent).toBe(1)
  })
})
