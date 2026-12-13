// Web Push with WebCrypto only: VAPID (RFC 8292) + aes128gcm payload encryption (RFC 8291).

const enc = new TextEncoder()

export function b64url(buf: ArrayBuffer | Uint8Array): string {
  const b = buf instanceof Uint8Array ? buf : new Uint8Array(buf)
  let s = ''
  for (const x of b) s += String.fromCharCode(x)
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export function unb64url(s: string): Uint8Array<ArrayBuffer> {
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4))
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

function concat(...parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let o = 0
  for (const p of parts) {
    out.set(p, o)
    o += p.length
  }
  return out
}

async function hmac(key: Uint8Array<ArrayBuffer>, data: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  const k = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, data))
}

export interface PushSubscriptionJSON {
  endpoint: string
  keys: { p256dh: string; auth: string }
}

/** Test hook: fixed ephemeral key and salt (RFC 8291 example). */
export interface EncryptOptions {
  asKeyPair?: CryptoKeyPair
  salt?: Uint8Array<ArrayBuffer>
}

/** Encrypts a payload for one subscription (RFC 8291, single aes128gcm record). */
export async function encryptPayload(
  sub: PushSubscriptionJSON,
  payload: Uint8Array<ArrayBuffer>,
  opts: EncryptOptions = {},
): Promise<Uint8Array<ArrayBuffer>> {
  const uaPublic = unb64url(sub.keys.p256dh)
  const authSecret = unb64url(sub.keys.auth)
  const as =
    opts.asKeyPair ??
    ((await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])) as CryptoKeyPair)
  const asPublic = new Uint8Array((await crypto.subtle.exportKey('raw', as.publicKey)) as ArrayBuffer)
  const uaKey = await crypto.subtle.importKey('raw', uaPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, [])
  const ecdhSecret = new Uint8Array(
    await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey } as unknown as SubtleCryptoDeriveKeyAlgorithm, as.privateKey, 256),
  )
  const salt = opts.salt ?? crypto.getRandomValues(new Uint8Array(16))

  const prkKey = await hmac(authSecret, ecdhSecret)
  const keyInfo = concat(enc.encode('WebPush: info\0'), uaPublic, asPublic)
  const ikm = await hmac(prkKey, concat(keyInfo, new Uint8Array([1])))
  const prk = await hmac(salt, ikm)
  const cek = (await hmac(prk, concat(enc.encode('Content-Encoding: aes128gcm\0'), new Uint8Array([1])))).slice(0, 16)
  const nonce = (await hmac(prk, concat(enc.encode('Content-Encoding: nonce\0'), new Uint8Array([1])))).slice(0, 12)

  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt'])
  const padded = concat(payload, new Uint8Array([2])) // 0x02 = last record, no padding
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, padded))

  const rs = 4096
  const header = new Uint8Array(16 + 4 + 1 + asPublic.length)
  header.set(salt, 0)
  new DataView(header.buffer).setUint32(16, rs)
  header[20] = asPublic.length
  header.set(asPublic, 21)
  return concat(header, ct)
}

export interface Vapid {
  /** base64url raw public key (65 bytes) */
  publicKey: string
  /** private key as JWK JSON */
  privateJwk: string
  /** mailto: or https: contact for push services */
  subject: string
}

const jwtCache = new Map<string, { token: string; exp: number }>()

async function vapidJwt(v: Vapid, audience: string, now: number): Promise<string> {
  const cached = jwtCache.get(audience)
  if (cached && cached.exp - 3600 > now / 1000) return cached.token
  const exp = Math.floor(now / 1000) + 12 * 3600
  const header = b64url(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })))
  const claims = b64url(enc.encode(JSON.stringify({ aud: audience, exp, sub: v.subject })))
  const key = await crypto.subtle.importKey('jwk', JSON.parse(v.privateJwk) as JsonWebKey, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign'])
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc.encode(`${header}.${claims}`))
  const token = `${header}.${claims}.${b64url(sig)}`
  jwtCache.set(audience, { token, exp })
  return token
}

export interface PushResult {
  endpoint: string
  status: number
  /** the subscription is gone and should be removed */
  gone: boolean
}

export async function sendPush(
  sub: PushSubscriptionJSON,
  payload: unknown,
  vapid: Vapid,
  opts: { ttl?: number; now?: number; fetch?: typeof fetch } = {},
): Promise<PushResult> {
  const body = await encryptPayload(sub, enc.encode(JSON.stringify(payload)))
  const audience = new URL(sub.endpoint).origin
  const jwt = await vapidJwt(vapid, audience, opts.now ?? Date.now())
  const res = await (opts.fetch ?? fetch)(sub.endpoint, {
    method: 'POST',
    headers: {
      Authorization: `vapid t=${jwt}, k=${vapid.publicKey}`,
      'Content-Encoding': 'aes128gcm',
      'Content-Type': 'application/octet-stream',
      TTL: String(opts.ttl ?? 3600),
      Urgency: 'high',
    },
    body,
  })
  return { endpoint: sub.endpoint, status: res.status, gone: res.status === 404 || res.status === 410 }
}
