import { For, onCleanup, onMount, Show } from 'solid-js'
import { keymap } from '../keys/keymap'
import { cheatsheet, confirmAsk, scopeAsk, setCheatsheet, setConfirmAsk, setScopeAsk } from './state'
import type { Scope } from '../domain/agenda-ops'

export function ScopePrompt() {
  onMount(() => {
    const pick = (s: Scope | null) => () => {
      const a = scopeAsk()
      setScopeAsk(null)
      a?.resolve(s)
    }
    const pop = keymap.push({
      id: 'scope',
      modal: true,
      bindings: [
        { keys: 't', desc: 'This event', run: pick('this') },
        { keys: 'f', desc: 'This and following', run: pick('following') },
        { keys: 'a', desc: 'All events', run: pick('all') },
        { keys: '<Esc>', desc: 'Cancel', run: pick(null) },
      ],
    })
    onCleanup(pop)
  })
  return (
    <div class="scope-prompt" role="dialog">
      {scopeAsk()?.label ?? ''} <b>this</b> <kbd>t</kbd> · <b>following</b> <kbd>f</kbd> · <b>all</b>{' '}
      <kbd>a</kbd> · <span class="muted">Esc cancels</span>
    </div>
  )
}

/** While a y/n question is up, the next key answers it (capture phase, before the keymap). */
export function ConfirmKeys() {
  onMount(() => {
    const onKey = (e: KeyboardEvent) => {
      if (['Shift', 'Control', 'Alt', 'Meta', 'CapsLock'].includes(e.key)) return
      e.preventDefault()
      e.stopPropagation()
      const a = confirmAsk()
      setConfirmAsk(null)
      a?.resolve(e.key === 'y' && !e.ctrlKey && !e.metaKey && !e.altKey)
    }
    window.addEventListener('keydown', onKey, true)
    onCleanup(() => window.removeEventListener('keydown', onKey, true))
  })
  return null
}

export function Cheatsheet() {
  const groups = () => {
    const m = new Map<string, { keys: string; desc: string }[]>()
    for (const b of keymap.visible()) {
      let l = m.get(b.group!)
      if (!l) m.set(b.group!, (l = []))
      l.push(b)
    }
    return [...m.entries()]
  }
  const list = groups()
  onMount(() => {
    const close = () => setCheatsheet(false)
    const pop = keymap.push({
      id: 'cheatsheet',
      modal: true,
      bindings: [
        { keys: '<Esc>', desc: 'Close', run: close },
        { keys: '?', desc: 'Close', run: close },
        { keys: 'q', desc: 'Close', run: close },
      ],
    })
    onCleanup(pop)
  })
  return (
    <div class="overlay" onClick={() => setCheatsheet(false)}>
      <div class="cheatsheet" onClick={(e) => e.stopPropagation()}>
        <h2>Keys</h2>
        <div class="cheat-grid">
          <For each={list}>
            {([group, items]) => (
              <section>
                <h3>{group}</h3>
                <For each={items}>
                  {(b) => (
                    <div class="cheat-row">
                      <kbd>{b.keys}</kbd>
                      <span>{b.desc}</span>
                    </div>
                  )}
                </For>
              </section>
            )}
          </For>
        </div>
        <p class="muted">Counts: 5j, 12x (a count starts with an unbound digit). Esc or ? closes.</p>
      </div>
    </div>
  )
}

export function Overlays() {
  return (
    <>
      <Show when={confirmAsk()}>
        <ConfirmKeys />
      </Show>
      <Show when={scopeAsk()}>
        <ScopePrompt />
      </Show>
      <Show when={cheatsheet()}>
        <Cheatsheet />
      </Show>
    </>
  )
}
