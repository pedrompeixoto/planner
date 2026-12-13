import { RECORD_TYPES, type Envelope, type RecordType } from './types'

/**
 * Last-write-wins: does `incoming` replace `stored`?
 * Newer updatedAt wins; on a tie the larger deviceId wins (deterministic everywhere).
 */
export function wins(
  incoming: Pick<Envelope, 'updatedAt' | 'deviceId'>,
  stored: Pick<Envelope, 'updatedAt' | 'deviceId'> | null | undefined,
): boolean {
  if (!stored) return true
  if (incoming.updatedAt !== stored.updatedAt) return incoming.updatedAt > stored.updatedAt
  return incoming.deviceId > stored.deviceId
}

const TYPES = new Set<string>(RECORD_TYPES)

export function isRecordType(t: unknown): t is RecordType {
  return typeof t === 'string' && TYPES.has(t)
}

/** Checks the envelope only; entity fields are opaque to the server. */
export function isEnvelope(r: unknown): r is Envelope {
  if (typeof r !== 'object' || r === null) return false
  const o = r as Record<string, unknown>
  return (
    isRecordType(o.type) &&
    typeof o.id === 'string' &&
    o.id.length > 0 &&
    o.id.length <= 200 &&
    typeof o.updatedAt === 'number' &&
    Number.isSafeInteger(o.updatedAt) &&
    typeof o.deviceId === 'string' &&
    o.deviceId.length > 0 &&
    o.deviceId.length <= 100 &&
    typeof o.deleted === 'boolean'
  )
}
