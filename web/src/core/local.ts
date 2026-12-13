// Device-local state (never synced), kept in localStorage.

import { uuidv7 } from '@planner/shared'
import { createSignal, type Accessor } from 'solid-js'

const PREFIX = 'planner.'

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(PREFIX + key)
    return raw == null ? fallback : (JSON.parse(raw) as T)
  } catch {
    return fallback
  }
}

function write(key: string, value: unknown) {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(value))
  } catch {
    // storage full or unavailable: device-local state is best effort
  }
}

/** A persisted signal. */
export function local<T>(key: string, fallback: T): [Accessor<T>, (v: T) => void] {
  const [get, set] = createSignal<T>(read(key, fallback))
  return [
    get,
    (v: T) => {
      set(() => v)
      write(key, v)
    },
  ]
}

export function deviceId(): string {
  let id = read<string | null>('deviceId', null)
  if (!id) {
    id = 'web-' + uuidv7()
    write('deviceId', id)
  }
  return id
}

export const [serverUrl, setServerUrl] = local<string>('serverUrl', '')
export const [syncToken, setSyncToken] = local<string>('syncToken', '')
export const [notifyOn, setNotifyOn] = local<boolean>('notify', false)
/** date of the last :export, and of the last "back up" hint (at most one per day) */
export const [lastExport, setLastExport] = local<string>('lastExport', '')
export const [backupHinted, setBackupHinted] = local<string>('backupHinted', '')
