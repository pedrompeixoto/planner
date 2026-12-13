// Generates a VAPID key pair for Web Push and prints the wrangler commands to store it.
const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])
const jwk = await crypto.subtle.exportKey('jwk', kp.privateKey)
const raw = new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey))
const pub = Buffer.from(raw).toString('base64url')
console.log('VAPID_PUBLIC_KEY=' + pub)
console.log('VAPID_PRIVATE_JWK=' + JSON.stringify({ kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y, d: jwk.d }))
console.log('\nStore them with:\n  npx wrangler secret put VAPID_PUBLIC_KEY\n  npx wrangler secret put VAPID_PRIVATE_JWK')
