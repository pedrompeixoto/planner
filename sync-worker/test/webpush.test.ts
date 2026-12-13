import { describe, expect, it } from 'vitest'
import { b64url, encryptPayload, unb64url } from '../src/webpush'

// RFC 8291 section 5 / appendix A example
const V = {
  plaintext: 'When I grow up, I want to be a watermelon',
  asPrivate: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw',
  asPublic: 'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8',
  uaPublic: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
  auth: 'BTBZMqHH6r4Tts7J_aSIgg',
  salt: 'DGv6ra1nlYgDCS1FRnbzlw',
  result:
    'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN',
}

async function asKeyPair(): Promise<CryptoKeyPair> {
  const pub = unb64url(V.asPublic)
  const jwk: JsonWebKey = {
    kty: 'EC',
    crv: 'P-256',
    d: V.asPrivate,
    x: b64url(pub.slice(1, 33)),
    y: b64url(pub.slice(33, 65)),
    ext: true,
  }
  const privateKey = await crypto.subtle.importKey('jwk', jwk, { name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])
  const publicKey = await crypto.subtle.importKey('raw', pub, { name: 'ECDH', namedCurve: 'P-256' }, true, [])
  return { privateKey, publicKey }
}

describe('web push encryption', () => {
  it('matches the RFC 8291 example', async () => {
    const out = await encryptPayload(
      { endpoint: 'https://push.example.net/x', keys: { p256dh: V.uaPublic, auth: V.auth } },
      new TextEncoder().encode(V.plaintext),
      { asKeyPair: await asKeyPair(), salt: unb64url(V.salt) },
    )
    expect(b64url(out)).toBe(V.result)
  })
})
