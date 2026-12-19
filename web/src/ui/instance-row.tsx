import type { Instance } from '@planner/shared'
import { Show } from 'solid-js'
import { today } from '../core/clock'
import { data } from '../core/derived'
import { formatReminder } from '../domain/quickadd'
import { formatShortDate } from './format'
import { InlineEdit } from './InlineEdit'
import { NotesIcon } from './NotesIcon'
import { RowMenu, type MenuItem } from './RowMenu'
import { editor } from './state'

/** A day-task row (also used for timed entries in the Today list). */
export function InstanceRow(props: {
  inst: Instance
  cursor: boolean
  section?: 'overdue' | 'carried' | 'tasks' | 'timed'
  onClick?: () => void
  onToggle?: () => void
  onPointerDown?: (e: PointerEvent) => void
  /** hover `⋯` actions; `onClick` runs first so the cursor is on this row */
  menu?: MenuItem[]
}) {
  const i = () => props.inst
  const reminder = () => data.reminders().get(i().item.id)?.[0]
  const editing = () => editor()?.key === i().key
  return (
    <div
      class="irow"
      classList={{ cursor: props.cursor, done: i().done, [props.section ?? 'tasks']: true }}
      data-key={i().key}
      onClick={() => props.onClick?.()}
      onPointerDown={(e) => props.onPointerDown?.(e)}
    >
      <span
        class="check"
        classList={{ on: i().done }}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation()
          props.onToggle?.()
        }}
      />
      <Show when={i().start}>
        <span class="time">
          {i().start}
          <Show when={i().end}>–{i().end}</Show>
        </span>
      </Show>
      <Show when={editing()} fallback={<span class="title">{i().title}</span>}>
        <InlineEdit editor={editor()!} />
      </Show>
      <Show when={props.section === 'overdue'}>
        <span class="badge danger">overdue · {formatShortDate(i().date)}</span>
      </Show>
      <Show when={props.section === 'carried' && i().date < today()}>
        <span class="badge muted">from {formatShortDate(i().date)}</span>
      </Show>
      <Show when={i().item.repeat}>
        <span class="icon" title="Repeats">↻</span>
      </Show>
      <Show when={reminder()}>
        {(r) => (
          <span class="icon mono" title="Reminder">
            @{formatReminder(r())}
          </span>
        )}
      </Show>
      <Show when={!i().start && !i().item.rollover && props.section === 'tasks'}>
        <span class="icon muted" title="Doesn't roll over">⇥</span>
      </Show>
      <Show when={i().notes}>
        <NotesIcon />
      </Show>
      <Show when={props.menu}>{(items) => <RowMenu items={items()} onOpen={() => props.onClick?.()} />}</Show>
    </div>
  )
}
