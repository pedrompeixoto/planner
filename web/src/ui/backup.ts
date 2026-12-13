// :export / :import (spec/sync-protocol.md "Export / import").

import { isEnvelope, RECORD_TYPES, type AnyRecord } from '@planner/shared'
import { store } from '../core/app'
import { today } from '../core/clock'
import { backupHinted, lastExport, setBackupHinted, setLastExport } from '../core/local'
import { flash } from './state'

export function exportJson() {
  const records: AnyRecord[] = []
  for (const t of RECORD_TYPES) for (const r of store.map(t).values()) if (!r.deleted) records.push(r)
  const blob = new Blob([JSON.stringify({ version: 1, records })], { type: 'application/json' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = `planner-${today()}.json`
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  setLastExport(today())
  flash(`Exported ${records.length} records`)
}

/** Days since the last export, or null if never. */
export function daysSinceExport(): number | null {
  const last = lastExport()
  if (!last) return null
  return Math.round((Date.parse(today()) - Date.parse(last)) / 86_400_000)
}

/** At most once a day: suggest :export after 30 days, or never exported with 50+ records. */
export function backupHint() {
  if (backupHinted() === today()) return
  let n = 0
  for (const t of RECORD_TYPES) for (const r of store.map(t).values()) if (!r.deleted) n++
  const days = daysSinceExport()
  const text =
    days === null ? (n >= 50 ? 'No backup yet — :export saves a JSON copy' : null)
    : days >= 30 ? `Last backup ${days} days ago — :export saves a fresh one` : null
  if (!text) return
  setBackupHinted(today())
  flash(text)
}

export function importJson() {
  const input = document.createElement('input')
  input.type = 'file'
  input.accept = 'application/json,.json'
  input.onchange = async () => {
    const file = input.files?.[0]
    if (!file) return
    try {
      const parsed = JSON.parse(await file.text()) as { version?: number; records?: unknown[] }
      if (parsed.version !== 1 || !Array.isArray(parsed.records)) throw new Error('not a planner export')
      const recs = parsed.records.filter(isEnvelope) as AnyRecord[]
      // merge with LWW, then queue them like local edits so they sync
      const applied = store.applyRemote(recs)
      store.enqueue(recs.filter((r) => store.peek(r.type, r.id) === r))
      flash(`Imported ${applied} of ${recs.length} records (newer local versions kept)`)
    } catch (e) {
      flash(`Import failed: ${e instanceof Error ? e.message : e}`, true)
    }
  }
  input.click()
}
