// Agenda actions shared by the Today and Agenda screens. Each user action is one undo step.

import {
  addDays,
  fromMinutes,
  keyBetween,
  toMinutes,
  uuidv7,
  type AgendaItem,
  type Instance,
  type LocalDate,
  type Reminder,
} from '@planner/shared'
import { store } from '../core/app'
import { today } from '../core/clock'
import { data, opsCtx } from '../core/derived'
import { setting } from '../core/settings'
import type { Draft } from '../core/store'
import {
  deleteInstance,
  editInstance,
  isOccurrence,
  scopeAllowed,
  stopRepeat,
  toggleInstance,
  type Patch,
  type Scope,
} from '../domain/agenda-ops'
import { formatReminder, parseQuickAdd, parseRepeat, parseReminder, parseTimeRange } from '../domain/quickadd'
import { deleteEntriesText, deleteRepeatingLabel } from './delete-text'
import { askConfirm, askScope, askText, flash } from './state'

const STEP = 15

/** Asks for a scope if the instance is an occurrence; null = cancelled. */
async function scopeFor(inst: Instance, patch?: Patch): Promise<Scope | null> {
  if (!isOccurrence(inst)) return 'all'
  const s = await askScope()
  if (s && patch && !scopeAllowed(inst, patch, s)) {
    flash("One occurrence can't switch between timed and day task: use following or all", true)
    return null
  }
  return s
}

export async function editInst(inst: Instance, patch: Patch, label = 'edit') {
  const scope = await scopeFor(inst, patch)
  if (!scope) return
  store.commit(editInstance(opsCtx, inst, patch, scope), label)
}

export function toggleInst(inst: Instance) {
  store.commit(toggleInstance(opsCtx, inst, today()), inst.done ? 'undone' : 'done')
}

/** Asks first (setting confirmDelete): once for the plain entries, then a scope for each repeating one. */
export async function removeInsts(insts: readonly Instance[]) {
  const plain = insts.filter((i) => !isOccurrence(i))
  const repeating = insts.filter((i) => isOccurrence(i))
  if (plain.length && (!setting('confirmDelete') || (await askConfirm(deleteEntriesText(plain.map((i) => i.title)))))) {
    store.commit(
      plain.flatMap((i) => deleteInstance(opsCtx, i, 'all')),
      'delete',
    )
    flash(plain.length > 1 ? `Deleted ${plain.length} entries (u to undo)` : 'Deleted (u to undo)')
  }
  for (const inst of repeating) {
    const scope = await askScope(deleteRepeatingLabel(inst.title))
    if (scope) store.commit(deleteInstance(opsCtx, inst, scope), 'delete')
  }
}

/** Moves a timed entry by `minutes`, keeping its length. */
export function shiftTime(inst: Instance, minutes: number) {
  if (!inst.start) return
  const len = inst.end ? toMinutes(inst.end) - toMinutes(inst.start) : 60
  const st = Math.max(0, Math.min(24 * 60 - len - 1, toMinutes(inst.start) + minutes))
  void editInst(inst, { start: fromMinutes(st), end: fromMinutes(st + len) }, 'move')
}

export function resize(inst: Instance, minutes: number) {
  if (!inst.start) return
  const end = inst.end ? toMinutes(inst.end) : toMinutes(inst.start) + 60
  const next = Math.max(toMinutes(inst.start) + STEP, Math.min(24 * 60 - 1, end + minutes))
  void editInst(inst, { end: fromMinutes(next) }, 'resize')
}

export function moveDays(inst: Instance, days: number) {
  // moving a carried-over task moves it relative to the day it is shown on
  const from = inst.date < today() && !inst.start && !inst.done ? today() : inst.date
  void editInst(inst, { date: addDays(from, days) }, 'move day')
}

export function toggleRollover(inst: Instance) {
  if (inst.start) return flash('Timed entries never roll over')
  store.commit([{ ...inst.item, rollover: !inst.item.rollover }], 'rollover')
  flash(inst.item.rollover ? 'Rollover off: shows as overdue' : 'Rollover on: carries over')
}

/** Creates an item from quick-add text on `date`, placed after `afterKey` among day tasks. */
export function createFromQuickAdd(text: string, date: LocalDate, afterKey: string | null, beforeKey: string | null) {
  const q = parseQuickAdd(text, date)
  if (!q.title.trim()) return null
  let sortKey: string
  try {
    sortKey = keyBetween(afterKey, beforeKey)
  } catch {
    sortKey = keyBetween(afterKey, null)
  }
  const item: Draft<AgendaItem> = {
    type: 'agenda',
    id: uuidv7(),
    deleted: false,
    date,
    start: q.start,
    end: q.end,
    title: q.title,
    notes: '',
    done: false,
    completedOn: null,
    rollover: q.rollover ?? setting('rolloverDefault'),
    taskId: null,
    sortKey,
    repeat: q.repeat,
  }
  const drafts: Draft[] = [item]
  if (q.reminder) drafts.push(reminderDraft(item.id, q.reminder))
  store.commit(drafts, 'add')
  return item.id
}

function reminderDraft(itemId: string, spec: { offsetMinutes: number | null; atTime: string | null }): Draft<Reminder> {
  return {
    type: 'reminder',
    id: uuidv7(),
    deleted: false,
    itemId,
    offsetMinutes: spec.offsetMinutes,
    atTime: spec.atTime,
    devices: setting('defaultReminderDevices'),
  }
}

/** `R`: add, edit or remove the reminder of an item (series-wide for occurrences). */
export async function editReminder(inst: Instance) {
  const existing = data.reminders().get(inst.item.id)?.[0]
  const initial = existing ? formatReminder(existing) : inst.start ? '0' : '09:00'
  const value = await askText('Reminder (-15 = min before, 9:30 = at, empty = none):', initial)
  if (value === null) return
  if (!value.trim()) {
    if (existing) store.commit([{ ...existing, deleted: true }], 'remove reminder')
    return flash('Reminder removed')
  }
  const spec = parseReminder(value)
  if (!spec) return flash(`Not a reminder: ${value}`, true)
  if (spec.offsetMinutes != null && !inst.start) return flash('Day tasks need a time: use e.g. 9:30', true)
  store.commit([existing ? { ...existing, ...spec } : reminderDraft(inst.item.id, spec)], 'reminder')
  flash('Reminder set')
}

/** `:at 14:00` / `:at 14-15:30` / `:at none`. */
export function atCommand(inst: Instance, arg: string) {
  const a = arg.trim()
  if (a === 'none') return void editInst(inst, { start: null, end: null }, 'at')
  const r = parseTimeRange(a, true)
  if (!r) return flash(`Not a time: ${a}`, true)
  void editInst(inst, { start: r[0], end: r[1] }, 'at')
}

/** `:repeat mon,wed` / `:repeat none` (applies to the whole series). */
export function repeatCommand(inst: Instance, arg: string) {
  const a = arg.trim()
  if (a === 'none') {
    if (!inst.item.repeat) return flash('Not repeating')
    store.commit(stopRepeat(opsCtx, inst), 'stop repeat')
    return flash('Repeat removed')
  }
  const start = inst.item.repeat ? inst.item.date : inst.date
  const r = parseRepeat(a, start)
  if (!r) return flash(`Not a repeat: ${a}`, true)
  store.commit([{ ...inst.item, date: start, repeat: r, done: false, completedOn: null }], 'repeat')
  flash('Repeats ' + a)
}
