// Sync client (spec/sync-protocol.md). Never on the UI path: everything here runs
// after the local write is already visible.

import type { SyncRequest, SyncResponse } from '@planner/shared'
import { createSignal } from 'solid-js'
import { setClockOffset } from './clock'
import type { Store } from './store'

export type SyncStatus = 'off' | 'idle' | 'syncing' | 'error'

const BATCH = 200
const DEBOUNCE = 2_000
const INTERVAL = 60_000
const BACKOFF_MIN = 2_000
const BACKOFF_MAX = 5 * 60_000

export interface SyncOptions {
  url: () => string
  token: () => string
  fetch?: typeof fetch
  /** called after each successful sync that changed local data */
  onPulled?: (n: number) => void
  onSynced?: () => void
}

export class SyncClient {
  private statusSig = createSignal<SyncStatus>('off')
  private errorSig = createSignal<string>('')
  private lastSig = createSignal<number>(0)
  readonly status = this.statusSig[0]
  readonly error = this.errorSig[0]
  readonly lastSyncAt = this.lastSig[0]

  private running: Promise<void> | null = null
  private again = false
  private debounce: ReturnType<typeof setTimeout> | undefined
  private retry: ReturnType<typeof setTimeout> | undefined
  private backoff = BACKOFF_MIN
  private fetchFn: typeof fetch

  constructor(
    private store: Store,
    private opts: SyncOptions,
  ) {
    this.fetchFn = opts.fetch ?? ((...a) => fetch(...a))
    this.statusSig[1](this.configured() ? 'idle' : 'off')
  }

  configured() {
    return !!this.opts.url() && !!this.opts.token()
  }

  private cursorKey() {
    return 'syncCursor:' + this.opts.url()
  }

  /** Wires the triggers: local writes (debounced), a timer while visible, focus, online. */
  start(): () => void {
    const offWrite = this.store.onLocalWrite(() => {
      clearTimeout(this.debounce)
      this.debounce = setTimeout(() => void this.syncNow(), DEBOUNCE)
    })
    const tick = setInterval(() => {
      if (document.visibilityState === 'visible') void this.syncNow()
    }, INTERVAL)
    const onVisible = () => {
      if (document.visibilityState === 'visible') void this.syncNow()
      else void this.store.flush()
    }
    const onOnline = () => void this.syncNow()
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('online', onOnline)
    void this.syncNow()
    return () => {
      offWrite()
      clearInterval(tick)
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('online', onOnline)
    }
  }

  /** Syncs now; if a sync is running, runs once more after it. */
  syncNow(): Promise<void> {
    clearTimeout(this.debounce)
    if (!this.configured()) {
      this.statusSig[1]('off')
      return Promise.resolve()
    }
    if (this.running) {
      this.again = true
      return this.running
    }
    this.running = this.run().finally(() => {
      this.running = null
      if (this.again) {
        this.again = false
        void this.syncNow()
      }
    })
    return this.running
  }

  private async run() {
    clearTimeout(this.retry)
    this.statusSig[1]('syncing')
    try {
      let cursor = await this.store.getMeta<number>(this.cursorKey(), 0)
      let pulled = 0
      for (;;) {
        const pending = this.store.pending()
        const changes = pending.slice(0, BATCH)
        const body: SyncRequest = { deviceId: this.store.deviceId, cursor, changes }
        const t0 = Date.now()
        const res = await this.fetchFn(this.opts.url().replace(/\/+$/, '') + '/sync', {
          method: 'POST',
          headers: { Authorization: `Bearer ${this.opts.token()}`, 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        })
        if (!res.ok) {
          const msg = await res.text().catch(() => '')
          throw new Error(`${res.status} ${msg.slice(0, 200)}`)
        }
        const data = (await res.json()) as SyncResponse
        const t1 = Date.now()
        const offset = Math.round(data.serverTime - (t0 + t1) / 2)
        setClockOffset(offset)
        void this.store.setMeta('clockOffset', offset)
        this.store.acknowledge(changes)
        pulled += this.store.applyRemote(data.changes)
        cursor = data.cursor
        await this.store.setMeta(this.cursorKey(), cursor)
        if (!data.more && pending.length <= BATCH) break
      }
      await this.store.flush()
      this.backoff = BACKOFF_MIN
      this.errorSig[1]('')
      this.lastSig[1](Date.now())
      this.statusSig[1]('idle')
      if (pulled) this.opts.onPulled?.(pulled)
      this.opts.onSynced?.()
    } catch (e) {
      this.errorSig[1](e instanceof Error ? e.message : String(e))
      this.statusSig[1]('error')
      this.retry = setTimeout(() => void this.syncNow(), this.backoff)
      this.backoff = Math.min(this.backoff * 2.5, BACKOFF_MAX)
    }
  }
}
