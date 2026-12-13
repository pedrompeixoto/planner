// Edits to agenda instances, including the this / following / all scopes for
// recurring series (spec/data-model.md "Editing a recurring item").
// Functions return drafts; the caller commits them as one undo step.

import {
  addDays,
  diffDays,
  expand,
  occurrenceId,
  type AgendaItem,
  type Instance,
  type LocalDate,
  type LocalTime,
  type Occurrence,
  type Reminder,
  type Repeat,
} from '@planner/shared'
import type { Draft } from '../core/store'

export type Scope = 'this' | 'following' | 'all'

export interface Patch {
  date?: LocalDate
  /** null = make it a day task (end must be null too) */
  start?: LocalTime | null
  end?: LocalTime | null
  title?: string
  notes?: string
}

export interface OpsCtx {
  occurrencesOf(seriesId: string): Occurrence[]
  remindersOf(itemId: string): Reminder[]
  newId(): string
}

export const isOccurrence = (i: Instance) => i.originalDate !== null

/** Whether a patch needs the scope prompt (only edits to occurrences do). */
export const needsScope = (i: Instance) => isOccurrence(i)

/** Patches that switch an occurrence between timed and untimed can't be "this event" only. */
export function scopeAllowed(i: Instance, patch: Patch, scope: Scope): boolean {
  if (scope !== 'this' || patch.start === undefined) return true
  return (patch.start === null) === (i.item.start === null)
}

function blankOccurrence(series: AgendaItem, originalDate: LocalDate): Draft<Occurrence> {
  return {
    type: 'occurrence',
    id: occurrenceId(series.id, originalDate),
    deleted: false,
    seriesId: series.id,
    originalDate,
    cancelled: false,
    done: false,
    completedOn: null,
    date: null,
    start: null,
    end: null,
    title: null,
    notes: null,
  }
}

function occurrenceDraft(ctx: OpsCtx, inst: Instance): Draft<Occurrence> {
  const existing = ctx.occurrencesOf(inst.item.id).find((o) => o.originalDate === inst.originalDate)
  return existing ? { ...existing, deleted: false } : blankOccurrence(inst.item, inst.originalDate!)
}

function applyToItem(item: AgendaItem, p: Patch): AgendaItem {
  const out = { ...item }
  if (p.title !== undefined) out.title = p.title
  if (p.notes !== undefined) out.notes = p.notes
  if (p.start !== undefined) {
    out.start = p.start
    out.end = p.start === null ? null : (p.end ?? item.end)
  } else if (p.end !== undefined) out.end = p.end
  if (p.date !== undefined) out.date = p.date
  return out
}

function shiftWeekdays(r: Repeat, delta: number): Repeat {
  if (r.freq !== 'weekly' || delta % 7 === 0) return r
  const wds = r.weekdays.map((d) => ((((d - 1 + delta) % 7) + 7) % 7) + 1).sort((a, b) => a - b)
  return { ...r, weekdays: wds }
}

/** Clears the fields this patch changes from an occurrence override. */
function clearOverrides(o: Draft<Occurrence>, p: Patch): Draft<Occurrence> {
  const out = { ...o }
  if (p.title !== undefined) out.title = null
  if (p.notes !== undefined) out.notes = null
  if (p.start !== undefined || p.end !== undefined) {
    out.start = null
    out.end = null
  }
  if (p.date !== undefined) out.date = null
  return out
}

const isEmptyOverride = (o: Draft<Occurrence>) =>
  !o.cancelled && !o.done && o.date === null && o.start === null && o.title === null && o.notes === null

export function editInstance(ctx: OpsCtx, inst: Instance, patch: Patch, scope: Scope = 'this'): Draft[] {
  const series = inst.item
  if (!isOccurrence(inst)) return [applyToItem(series, patch)]
  if (scope === 'following' && inst.originalDate === series.date) scope = 'all'
  const delta = patch.date !== undefined ? diffDays(patch.date, inst.date) : 0

  if (scope === 'this') {
    const o = occurrenceDraft(ctx, inst)
    const orig = inst.originalDate!
    if (patch.title !== undefined) o.title = patch.title === series.title ? null : patch.title
    if (patch.notes !== undefined) o.notes = patch.notes === series.notes ? null : patch.notes
    if (patch.start !== undefined || patch.end !== undefined) {
      const start = patch.start !== undefined ? patch.start : inst.start
      const end = patch.end !== undefined ? patch.end : inst.end
      const same = start === series.start && end === series.end
      o.start = same ? null : start
      o.end = same ? null : end
    }
    if (patch.date !== undefined) o.date = patch.date === orig ? null : patch.date
    return [o]
  }

  const out: Draft[] = []
  const own = ctx.occurrencesOf(series.id).find((o) => o.originalDate === inst.originalDate)
  const body: Patch = { ...patch, date: undefined }

  if (scope === 'all') {
    let s = applyToItem(series, body)
    if (delta && s.repeat) s = { ...s, date: addDays(series.date, delta), repeat: shiftWeekdays(s.repeat, delta) }
    out.push(s)
    if (own) out.push(clearOverrides(own, patch))
    return out
  }

  // following: end this series the day before, start a new one here
  const orig = inst.originalDate!
  const r = series.repeat!
  const before = r.count != null ? expand(series.date, r, series.date, addDays(orig, -1)).length : 0
  out.push({ ...series, repeat: { ...r, until: addDays(orig, -1), count: null } })
  const id = ctx.newId()
  let next: AgendaItem = {
    ...applyToItem(series, body),
    id,
    date: addDays(orig, delta),
    repeat: shiftWeekdays({ ...r, count: r.count != null ? Math.max(1, r.count - before) : null }, delta),
  }
  next = { ...next, done: false, completedOn: null }
  out.push(next)
  for (const o of ctx.occurrencesOf(series.id)) {
    if (o.originalDate < orig) continue
    out.push({ ...o, deleted: true })
    const moved: Draft<Occurrence> = {
      ...o,
      id: occurrenceId(id, addDays(o.originalDate, delta)),
      seriesId: id,
      originalDate: addDays(o.originalDate, delta),
      date: o.date ? addDays(o.date, delta) : null,
    }
    const fixed = o.originalDate === orig ? clearOverrides(moved, patch) : moved
    if (!isEmptyOverride(fixed)) out.push(fixed)
  }
  for (const rem of ctx.remindersOf(series.id)) out.push({ ...rem, id: ctx.newId(), itemId: id })
  return out
}

export function deleteInstance(ctx: OpsCtx, inst: Instance, scope: Scope = 'this'): Draft[] {
  const series = inst.item
  const dropReminders = (id: string) => ctx.remindersOf(id).map((r) => ({ ...r, deleted: true }))
  if (!isOccurrence(inst)) return [{ ...series, deleted: true }, ...dropReminders(series.id)]
  if (scope === 'following' && inst.originalDate === series.date) scope = 'all'

  if (scope === 'this') return [{ ...occurrenceDraft(ctx, inst), cancelled: true }]
  if (scope === 'all') {
    return [
      { ...series, deleted: true },
      ...ctx.occurrencesOf(series.id).map((o) => ({ ...o, deleted: true })),
      ...dropReminders(series.id),
    ]
  }
  const orig = inst.originalDate!
  const r = series.repeat!
  return [
    { ...series, repeat: { ...r, until: addDays(orig, -1), count: null } },
    ...ctx
      .occurrencesOf(series.id)
      .filter((o) => o.originalDate >= orig)
      .map((o) => ({ ...o, deleted: true })),
  ]
}

export function toggleInstance(ctx: OpsCtx, inst: Instance, today: LocalDate): Draft[] {
  const done = !inst.done
  const completedOn = done ? today : null
  if (!isOccurrence(inst)) return [{ ...inst.item, done, completedOn }]
  return [{ ...occurrenceDraft(ctx, inst), done, completedOn }]
}

/** Remove the repeat: the series becomes a single item on this instance's date. */
export function stopRepeat(ctx: OpsCtx, inst: Instance): Draft[] {
  const s = inst.item
  return [
    { ...s, repeat: null, date: inst.date, start: inst.start, end: inst.end, title: inst.title },
    ...ctx.occurrencesOf(s.id).map((o) => ({ ...o, deleted: true })),
  ]
}
