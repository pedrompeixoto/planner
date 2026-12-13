export interface Env {
  DB: D1Database
  SYNC_TOKEN: string
  /** base64url raw P-256 public key (wrangler secret) */
  VAPID_PUBLIC_KEY?: string
  /** private key JWK as JSON (wrangler secret) */
  VAPID_PRIVATE_JWK?: string
  /** contact for push services, mailto: or https: (wrangler.jsonc var) */
  VAPID_SUBJECT?: string
}
