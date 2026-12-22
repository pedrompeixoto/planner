// Details panel (Enter): notes, tags, time, rollover, reminder, repeat.

import { occurrenceInstance, singleInstance, type Instance, type LocalDate, type MealSlot } from '@planner/shared'
import { createSignal, Match, onMount, Show, Switch } from 'solid-js'
import { store } from '../core/app'
import { data } from '../core/derived'
import { describeRepeat, formatRepeat, formatReminder, parseReminder, parseRepeat, parseTimeRange } from '../domain/quickadd'
import { formatLongDate } from './format'
import { LeftoversPanel } from './LeftoversPanel'
import { MealPanel } from './MealPanel'
import { RecipePanel } from './RecipePanel'
import { ReviewPanel } from './ReviewPanel'
import { panelKeys } from './panel'
import { editInst, repeatCommand } from './agenda-actions'
import { flash, setDetails, type DetailsTarget } from './state'
import { setting } from '../core/settings'
import { uuidv7, isLocalDate } from '@planner/shared'
import type { Patch } from '../domain/agenda-ops'

export function findInstance(key: string): Instance | null {
  const colon = key.indexOf(':')
  if (colon < 0) {
    const it = store.peek('agenda', key)
    return it && !it.deleted ? singleInstance(it) : null
  }
  const series = store.peek('agenda', key.slice(0, colon))
  if (!series || series.deleted) return null
  return occurrenceInstance(series, key.slice(colon + 1), store.peek('occurrence', key) ?? null)
}

export function Details(props: { target: DetailsTarget }) {
  return (
    <div class="overlay side" onClick={(e) => e.target === e.currentTarget && setDetails(null)}>
      <Switch>
        <Match when={props.target.kind === 'task'}>
          <TaskDetails id={(props.target as { id: string }).id} />
        </Match>
        <Match when={props.target.kind === 'agenda'}>
          <AgendaDetails key={(props.target as { key: string }).key} />
        </Match>
        <Match when={props.target.kind === 'meal'}>
          <MealPanel {...(props.target as { date: LocalDate; slot: MealSlot; pick?: boolean })} />
        </Match>
        <Match when={props.target.kind === 'leftovers'}>
          <LeftoversPanel id={(props.target as { id: string }).id} />
        </Match>
        <Match when={props.target.kind === 'recipe'}>
          <RecipePanel id={(props.target as { id: string }).id} />
        </Match>
        <Match when={props.target.kind === 'review'}>
          <ReviewPanel />
        </Match>
      </Switch>
    </div>
  )
}

function TaskDetails(props: { id: string }) {
  const t = store.peek('task', props.id)
  if (!t) {
    setDetails(null)
    return null
  }
  const [title, setTitle] = createSignal(t.title)
  const [notes, setNotes] = createSignal(t.notes)
  const [tags, setTags] = createSignal(t.tags.join(' '))
  let first!: HTMLTextAreaElement
  onMount(() => first.focus())
  const close = () => {
    setDetails(null)
    const cur = store.peek('task', props.id)
    if (!cur) return
    const nt = tags()
      .split(/[\s,]+/)
      .map((x) => x.replace(/^#/, ''))
      .filter(Boolean)
    const next = { ...cur, title: title().trim() || cur.title, notes: notes(), tags: [...new Set(nt)] }
    if (next.title !== cur.title || next.notes !== cur.notes || next.tags.join() !== cur.tags.join())
      store.commit([next], 'details')
  }
  return (
    <div class="panel" onKeyDown={panelKeys(close)}>
      <div class="panel-head">
        <span class="muted">Task</span>
        <button class="ghost" onClick={close}>
          Done <kbd>Esc</kbd>
        </button>
      </div>
      <input class="panel-title" value={title()} onInput={(e) => setTitle(e.currentTarget.value)} />
      <label>
        Notes
        <textarea ref={first} rows={10} value={notes()} onInput={(e) => setNotes(e.currentTarget.value)} />
      </label>
      <label>
        Tags
        <input value={tags()} onInput={(e) => setTags(e.currentTarget.value)} placeholder="work home" />
      </label>
      <p class="muted small">Created {new Date(t.createdAt).toLocaleString()}</p>
    </div>
  )
}

function AgendaDetails(props: { key: string }) {
  const inst = findInstance(props.key)
  if (!inst) {
    setDetails(null)
    return null
  }
  const reminder = data.reminders().get(inst.item.id)?.[0]
  const [title, setTitle] = createSignal(inst.title)
  const [notes, setNotes] = createSignal(inst.notes)
  const [date, setDate] = createSignal(inst.date)
  const [time, setTime] = createSignal(inst.start ? `${inst.start}-${inst.end ?? ''}` : '')
  const [rollover, setRollover] = createSignal(inst.item.rollover)
  const [rem, setRem] = createSignal(reminder ? formatReminder(reminder) : '')
  const [repeat, setRepeat] = createSignal(inst.item.repeat ? formatRepeat(inst.item.repeat) : '')
  let first!: HTMLTextAreaElement
  onMount(() => first.focus())

  const close = async () => {
    setDetails(null)
    const patch: Patch = {}
    if (title().trim() && title().trim() !== inst.title) patch.title = title().trim()
    if (notes() !== inst.notes) patch.notes = notes()
    if (date() !== inst.date) {
      if (isLocalDate(date())) patch.date = date()
      else flash(`Not a date: ${date()}`, true)
    }
    const tm = time().trim()
    const curTime = inst.start ? `${inst.start}-${inst.end ?? ''}` : ''
    if (tm !== curTime) {
      if (!tm) {
        patch.start = null
        patch.end = null
      } else {
        const r = parseTimeRange(tm, true)
        if (r) {
          patch.start = r[0]
          patch.end = r[1]
        } else flash(`Not a time: ${tm}`, true)
      }
    }
    if (Object.keys(patch).length) await editInst(inst, patch, 'details')
    const series = store.peek('agenda', inst.item.id)
    if (series && rollover() !== series.rollover) store.commit([{ ...series, rollover: rollover() }], 'rollover')
    const rv = rem().trim()
    if (rv !== (reminder ? formatReminder(reminder) : '')) {
      if (!rv && reminder) store.commit([{ ...reminder, deleted: true }], 'remove reminder')
      else if (rv) {
        const spec = parseReminder(rv)
        if (!spec) flash(`Not a reminder: ${rv}`, true)
        else
          store.commit(
            [
              reminder
                ? { ...reminder, ...spec }
                : {
                    type: 'reminder',
                    id: uuidv7(),
                    deleted: false,
                    itemId: inst.item.id,
                    ...spec,
                    devices: setting('defaultReminderDevices'),
                  },
            ],
            'reminder',
          )
      }
    }
    const rp = repeat().trim()
    if (rp !== (inst.item.repeat ? formatRepeat(inst.item.repeat) : '')) {
      const latest = findInstance(props.key) ?? inst
      repeatCommand(latest, rp || 'none')
    }
  }

  return (
    <div class="panel" onKeyDown={panelKeys(() => void close())}>
      <div class="panel-head">
        <span class="muted">{inst.originalDate ? 'Repeating event' : inst.start ? 'Event' : 'Day task'}</span>
        <button class="ghost" onClick={() => void close()}>
          Done <kbd>Esc</kbd>
        </button>
      </div>
      <input class="panel-title" value={title()} onInput={(e) => setTitle(e.currentTarget.value)} />
      <div class="row">
        <label>
          Date
          <input value={date()} onInput={(e) => setDate(e.currentTarget.value)} placeholder="YYYY-MM-DD" />
          <Hint ok={isLocalDate(date())} text={isLocalDate(date()) ? formatLongDate(date()) : 'Not a date (YYYY-MM-DD)'} />
        </label>
        <label>
          Time
          <input value={time()} onInput={(e) => setTime(e.currentTarget.value)} placeholder="14:00-15:00 (empty = day task)" />
          {(() => {
            const r = () => (time().trim() ? parseTimeRange(time().trim(), true) : null)
            return <Hint ok={!time().trim() || !!r()} text={!time().trim() ? 'Day task' : r() ? `${r()![0]}–${r()![1]}` : 'Not a time'} />
          })()}
        </label>
      </div>
      <label>
        Notes
        <textarea ref={first} rows={8} value={notes()} onInput={(e) => setNotes(e.currentTarget.value)} />
      </label>
      <div class="row">
        <label>
          Reminder
          <input value={rem()} onInput={(e) => setRem(e.currentTarget.value)} placeholder="-15, 0 or 9:30" />
          {(() => {
            const r = () => (rem().trim() ? parseReminder(rem().trim()) : null)
            const text = () => {
              const x = r()
              if (!rem().trim()) return 'No reminder'
              if (!x) return 'Not a reminder'
              if (x.atTime) return `At ${x.atTime}`
              return x.offsetMinutes === 0 ? 'At start' : `${x.offsetMinutes} min before`
            }
            return <Hint ok={!rem().trim() || !!r()} text={text()} />
          })()}
        </label>
        <label>
          Repeat
          <input value={repeat()} onInput={(e) => setRepeat(e.currentTarget.value)} placeholder="daily, mon,wed, 2w thu, monthly" />
          {(() => {
            const v = () => repeat().trim()
            const r = () => (v() && v() !== 'none' ? parseRepeat(v(), inst.date) : null)
            return <Hint ok={!v() || v() === 'none' || !!r()} text={!v() || v() === 'none' ? "Doesn't repeat" : r() ? describeRepeat(r()!) : 'Not a repeat'} />
          })()}
        </label>
      </div>
      <Show when={!inst.start}>
        <label class="check-label">
          <input type="checkbox" checked={rollover()} onChange={(e) => setRollover(e.currentTarget.checked)} />
          Roll over to the next day if unfinished (otherwise shows as overdue)
        </label>
      </Show>
    </div>
  )
}

/** What a field will mean once saved, under it; red when it can't be read. */
function Hint(props: { ok: boolean; text: string }) {
  return (
    <small class="field-hint" classList={{ err: !props.ok }}>
      {props.text}
    </small>
  )
}
