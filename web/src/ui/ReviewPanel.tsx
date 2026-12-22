// What the AI suggests for the shopping list: things to merge, and sizes that make amounts add up. Nothing
// changes until Apply; every line can be unticked or corrected first.

import { keepInLine, parseSizes, previewLine, type ReviewLine, type Sizes } from '@planner/shared'
import { createMemo, createSignal, For, onCleanup, onMount, Show } from 'solid-js'
import { store } from '../core/app'
import { applySuggestions, dropSuggestions, suggestions } from './ai-actions'
import { needsOf } from './meal-actions'
import { setDetails } from './state'

export function ReviewPanel() {
  let panel!: HTMLDivElement
  const rows = suggestions().map(row)
  onMount(() => panel.querySelector('input')?.focus())
  onCleanup(dropSuggestions)
  const merges = rows.filter((r) => r.ids.length > 1)
  const amounts = rows.filter((r) => r.ids.length === 1)
  const ready = () => rows.filter((r) => r.on() && r.preview())
  const wrong = () => ready().some((r) => r.sizes() === undefined)
  const close = () => setDetails(null)
  const apply = () => {
    if (wrong() || !ready().length) return
    applySuggestions(ready().map((r) => r.line()))
    close()
  }

  return (
    <div
      class="panel review-panel"
      ref={panel}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.key === 'Escape') close()
        else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey || (e.target as HTMLElement).tagName === 'INPUT')) apply()
        else return
        e.preventDefault()
      }}
    >
      <div class="panel-head">
        <span class="muted">Review list</span>
        <button class="ghost" onClick={close}>
          Cancel <kbd>Esc</kbd>
        </button>
      </div>
      <Show when={merges.length}>
        <h3 class="section">Merge</h3>
        <For each={merges}>{(r) => <Line row={r} />}</For>
      </Show>
      <Show when={amounts.length}>
        <h3 class="section">Quantities</h3>
        <For each={amounts}>{(r) => <Line row={r} />}</For>
      </Show>
      <p class="muted small">Sizes are estimates. They're remembered for each item, and your recipes stay as they are.</p>
      <div class="row meal-buttons">
        <button class="primary" disabled={wrong() || !ready().length} onClick={apply}>
          Apply {ready().length} <kbd>⏎</kbd>
        </button>
      </div>
    </div>
  )
}

/** A suggestion with what you change about it. */
function row(suggested: ReviewLine) {
  const [on, setOn] = createSignal(true)
  const [keep, setKeep] = createSignal(suggested.ids[0]!)
  const [pack, setPack] = createSignal(suggested.pack)
  const first = previewLine(suggested, store.map('shopItem'), needsOf)
  const [text, setText] = createSignal(first?.sizes ?? '')
  /** undefined = can't be read */
  const sizes = createMemo((): Sizes | null | undefined => (text() === first?.sizes ? suggested.sizes : parseSizes(text(), suggested.sizes)))
  const line = (): ReviewLine => ({ ...keepInLine(suggested, keep()), sizes: sizes() ?? null, pack: pack().trim() })
  const preview = createMemo(() => previewLine(line(), store.map('shopItem'), needsOf))
  const newPack = !!suggested.pack && !suggested.ids.some((id) => store.peek('shopItem', id)?.pack)
  return { ids: suggested.ids, names: first?.before ?? [], on, setOn, keep, setKeep, pack, setPack, newPack, text, setText, hasSizes: !!first?.sizes, sizes, line, preview }
}

function Line(props: { row: ReturnType<typeof row> }) {
  const r = props.row
  const amount = (s: string) => s || 'some'
  return (
    <div class="review-line" classList={{ off: !r.on() || !r.preview() }}>
      <label class="check-label">
        <input type="checkbox" checked={r.on()} onChange={(e) => r.setOn(e.currentTarget.checked)} />
        <Show when={r.preview()} fallback={<span>{r.names.map((b) => b.title).join(' + ')}: changed meanwhile</span>}>
          {(p) => (
            <span>
              <Show when={r.ids.length > 1} fallback={<b>{p().title}</b>}>
                {r.names.map((b) => `${b.title} (${amount(b.amount)})`).join(' + ')}
              </Show>
              <span class="review-after">
                {r.ids.length > 1 ? '' : amount(p().before[0]!.amount)} → {r.ids.length > 1 ? <b>{p().title}</b> : ''} {amount(p().after)}
              </span>
            </span>
          )}
        </Show>
      </label>
      <Show when={r.on() && r.preview()}>
        <Show when={r.ids.length > 1}>
          <label>
            Keep the name
            <select value={r.keep()} onChange={(e) => r.setKeep(e.currentTarget.value)}>
              <For each={r.names}>{(b) => <option value={b.id}>{b.title}</option>}</For>
            </select>
          </label>
        </Show>
        <Show when={r.hasSizes}>
          <label>
            Sizes
            <input value={r.text()} onInput={(e) => r.setText(e.currentTarget.value)} />
          </label>
          <Show when={r.sizes() === undefined}>
            <span class="err small">Write it like: 1 can = 400 g, 1 = 100 g</span>
          </Show>
        </Show>
        <Show when={r.newPack}>
          <label>
            Sold in packs of
            <input value={r.pack()} onInput={(e) => r.setPack(e.currentTarget.value)} />
          </label>
        </Show>
      </Show>
    </div>
  )
}
