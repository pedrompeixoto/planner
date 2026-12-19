// Mouse affordance: a `⋯` button shown on row hover with the row's actions (the keys do the same).

import { createSignal, For, onCleanup, Show, type JSX } from 'solid-js'

export interface MenuItem {
  label: string
  hint?: string
  danger?: boolean
  run: () => void
}

export function RowMenu(props: { items: MenuItem[]; onOpen?: () => void }) {
  const [open, setOpen] = createSignal(false)
  let root!: HTMLSpanElement
  const away = (e: PointerEvent) => {
    if (!root.contains(e.target as Node)) close()
  }
  const close = () => {
    setOpen(false)
    window.removeEventListener('pointerdown', away, true)
  }
  onCleanup(close)
  return (
    <span class="row-menu" classList={{ open: open() }} ref={root} onPointerDown={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()}>
      <button
        class="row-menu-btn"
        title="Actions"
        onClick={() => {
          if (open()) return close()
          props.onOpen?.()
          setOpen(true)
          window.addEventListener('pointerdown', away, true)
        }}
      >
        ⋯
      </button>
      <Show when={open()}>
        <div class="row-menu-pop">
          <For each={props.items}>
            {(it) => (
              <button
                classList={{ danger: !!it.danger }}
                onClick={() => {
                  close()
                  it.run()
                }}
              >
                <span>{it.label}</span>
                <Show when={it.hint}>
                  <kbd>{it.hint}</kbd>
                </Show>
              </button>
            )}
          </For>
        </div>
      </Show>
    </span>
  )
}

/** "+ Add task" at the end of a list, for the mouse; `o` does the same from the keyboard. */
export function AddRow(props: { label: string; hint?: string; onAdd: () => void; style?: JSX.CSSProperties }) {
  return (
    <button class="add-row" style={props.style} onClick={(e) => (e.stopPropagation(), props.onAdd())}>
      + {props.label}
      <Show when={props.hint}>
        <kbd>{props.hint}</kbd>
      </Show>
    </button>
  )
}
