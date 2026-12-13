// Reminders in this browser (spec PLAN.md phase 4):
// 1. While a tab is open: timers + the Notification API.
// 2. When the browser is closed: Web Push from the worker's cron, shown by sw.js.
// Both use the tag `${reminderId}:${fireAt}`, so a reminder never shows twice.

import { addDays, fireTimes, today as localToday, type FireTime } from '@planner/shared'
import { createEffect, createRoot, createSignal, on } from 'solid-js'
import { store, sync } from '../core/app'
import { data } from '../core/derived'
import { local, notifyOn, serverUrl, syncToken } from '../core/local'

const HORIZON = 24 * 3_600_000
const LATE_OK = 5 * 60_000

const [shownRaw, setShown] = local<string[]>('shownReminders', [])
const [tick, setTick] = createSignal(0)

export const notificationsAllowed = () =>
  typeof Notification !== 'undefined' && Notification.permission === 'granted'

/** Fire times for web reminders between `from` and `to` (epoch ms), in this device's zone. */
export function upcoming(from: number, to: number): FireTime[] {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
  const fromDate = localToday(undefined, from)
  const toDate = addDays(localToday(undefined, to), 1)
  const out: FireTime[] = []
  for (const list of data.reminders().values()) {
    for (const r of list) {
      if (!r.devices.includes('web')) continue
      const item = store.get('agenda', r.itemId)
      out.push(...fireTimes(r, item, data.occurrences().get(r.itemId), fromDate, toDate, from, to, zone))
    }
  }
  return out.sort((a, b) => a.fireAt - b.fireAt)
}

async function show(f: FireTime) {
  const i = f.instance
  const when = i.start ? `${i.start}${i.end ? '–' + i.end : ''}` : 'Today'
  const tag = `${f.reminderId}:${f.fireAt}`
  const opts: NotificationOptions = { body: when, tag, icon: '/favicon.svg' }
  try {
    const reg = await navigator.serviceWorker?.getRegistration()
    if (reg) return void (await reg.showNotification(i.title, opts))
  } catch {
    // fall back to a page notification
  }
  const n = new Notification(i.title, opts)
  n.onclick = () => {
    window.focus()
    n.close()
  }
}

function fireDue() {
  if (!notifyOn() || !notificationsAllowed()) return
  const now = Date.now()
  const shown = new Set(shownRaw())
  let changed = false
  for (const f of upcoming(now - LATE_OK, now)) {
    const tag = `${f.reminderId}:${f.fireAt}`
    if (shown.has(tag)) continue
    shown.add(tag)
    changed = true
    void show(f)
  }
  if (changed) setShown([...shown].slice(-200))
}

let timer: ReturnType<typeof setTimeout> | undefined

/** Schedules one timer for the next fire time; re-planned whenever data changes. */
function plan() {
  clearTimeout(timer)
  if (!notifyOn() || !notificationsAllowed()) return
  fireDue()
  const now = Date.now()
  const next = upcoming(now, now + HORIZON)[0]
  // re-check at least every 10 min (timers drift in background tabs)
  const wait = Math.min(next ? next.fireAt - now : Infinity, 10 * 60_000)
  timer = setTimeout(() => setTick(tick() + 1), Math.max(250, wait))
}

// ---- Web Push subscription ------------------------------------------------------

const [pushEndpoint, setPushEndpoint] = local<string>('pushEndpoint', '')

async function api(path: string, body?: unknown) {
  const res = await fetch(serverUrl().replace(/\/+$/, '') + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { Authorization: `Bearer ${syncToken()}`, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  if (!res.ok) throw new Error(`${path}: ${res.status}`)
  return res.json() as Promise<Record<string, unknown>>
}

function keyBytes(b64: string): Uint8Array<ArrayBuffer> {
  const bin = atob(b64.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (b64.length % 4)) % 4))
  return Uint8Array.from(bin, (c) => c.charCodeAt(0))
}

/** Subscribes this browser to Web Push (needs sync set up and notifications allowed). */
export async function syncPushSubscription(): Promise<string> {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) return 'Push not supported in this browser'
  const wanted = notifyOn() && sync.configured() && notificationsAllowed()
  const reg = wanted ? await navigator.serviceWorker.register('/sw.js') : await navigator.serviceWorker.getRegistration()
  const existing = (await reg?.pushManager.getSubscription()) ?? null
  if (!wanted || !reg) {
    if (existing) {
      await api('/push/unsubscribe', { endpoint: existing.endpoint }).catch(() => undefined)
      await existing.unsubscribe()
      setPushEndpoint('')
    }
    return 'Push off'
  }
  try {
    const { key } = (await api('/push/key')) as { key: string }
    let sub = existing
    if (sub && pushEndpoint() !== sub.endpoint) {
      // subscribed with another server's key: start over
      await sub.unsubscribe()
      sub = null
    }
    sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key) })
    await api('/push/subscribe', { subscription: sub.toJSON() })
    setPushEndpoint(sub.endpoint)
    return 'Push on'
  } catch (e) {
    return `Push unavailable: ${e instanceof Error ? e.message : e}`
  }
}

export function startReminders() {
  createRoot(() => {
    createEffect(
      on([tick, notifyOn, () => data.agenda(), () => data.occurrences(), () => data.reminders()], () => plan()),
    )
    // subscribe for push once sync works and reminders are on
    createEffect(on([notifyOn, serverUrl, syncToken], () => void syncPushSubscription().catch(() => undefined)))
  })
  document.addEventListener('visibilitychange', () => setTick(tick() + 1))
}
