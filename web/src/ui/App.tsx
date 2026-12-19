import { createEffect, createMemo, createSignal, For, Match, on, onCleanup, onMount, Show, Switch } from 'solid-js'
import { store, sync } from '../core/app'
import { keymap, tokenOf, type Binding } from '../keys/keymap'
import { Agenda } from '../screens/Agenda'
import { Habits } from '../screens/Habits'
import { Home } from '../screens/Home'
import { Meals } from '../screens/Meals'
import { Recipes } from '../screens/Recipes'
import { Settings } from '../screens/Settings'
import { Shop } from '../screens/Shop'
import { Today } from '../screens/Today'
import { Todo } from '../screens/Todo'
import { CommandLine } from './CommandLine'
import { runWeeklyPlan } from './meal-actions'
import { clearStaleCart } from './shop-actions'
import { today } from '../core/clock'
import { runCommand } from './commands'
import { Details } from './Details'
import { currentList, findIn } from './list'
import { Overlays } from './Overlays'
import {
  quickPreview,
  answerConfirm,
  cheatsheet,
  details,
  editor,
  flash,
  lastSearch,
  line,
  message,
  mode,
  screen,
  SCREENS,
  confirmAsk,
  setCheatsheet,
  setLastSearch,
  setLine,
  setScreen,
} from './state'

function search(query: string, dir: 1 | -1) {
  const api = currentList()
  if (!api || !query) return
  const i = api.searchAll ? api.searchAll(query, dir) : findIn(api, query, dir)
  if (i === null) flash(`Not found: ${query}${api.searchScope ?? ''}`, true)
  else api.setCursor(i)
}

const globalBindings: Binding[] = [
  ...SCREENS.map((s) => ({ keys: s.key, desc: s.label, group: 'Screens', run: () => setScreen(s.id) })),
  { keys: 'u', desc: 'Undo', group: 'Edit', run: () => flash(store.undo() ? 'Undone' : 'Nothing to undo') },
  { keys: '<C-r>', desc: 'Redo', group: 'Edit', run: () => flash(store.redo() ? 'Redone' : 'Nothing to redo') },
  {
    keys: ':',
    desc: 'Command line',
    group: 'Search & commands',
    run: () => setLine({ kind: 'command', label: '', initial: '', done: (v) => v !== null && runCommand(v) }),
  },
  {
    keys: '/',
    desc: 'Search',
    group: 'Search & commands',
    run: () =>
      setLine({
        kind: 'search',
        label: '',
        initial: '',
        done: (v) => {
          if (!v) return
          setLastSearch(v)
          search(v, 1)
        },
      }),
  },
  { keys: 'n', desc: 'Next match', group: 'Search & commands', run: () => search(lastSearch(), 1) },
  { keys: 'N', desc: 'Previous match', group: 'Search & commands', run: () => search(lastSearch(), -1) },
  { keys: '?', desc: 'This cheatsheet', group: 'Search & commands', run: () => setCheatsheet(true) },
  { keys: '<Esc>', desc: 'Cancel', run: () => keymap.reset() },
]

function isTyping(t: EventTarget | null) {
  if (!(t instanceof HTMLElement)) return false
  return t.isContentEditable || t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT'
}

export function App() {
  onMount(() => {
    const pop = keymap.push({ id: 'global', bindings: globalBindings })
    createEffect(on(today, clearStaleCart))
    // with sync set up it waits for the next sync instead (main.tsx)
    createEffect(on(today, () => !sync.configured() && runWeeklyPlan()))
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || isTyping(e.target) || e.isComposing) return
      const t = tokenOf(e)
      if (t && keymap.press(t)) e.preventDefault()
    }
    document.addEventListener('keydown', onKey)
    onCleanup(() => {
      pop()
      document.removeEventListener('keydown', onKey)
    })
  })

  return (
    <div class="app">
      <Nav />
      <main class="screen">
        <Switch>
          <Match when={screen() === 'today'}>
            <Today />
          </Match>
          <Match when={screen() === 'todo'}>
            <Todo />
          </Match>
          <Match when={screen() === 'agenda'}>
            <Agenda />
          </Match>
          <Match when={screen() === 'habits'}>
            <Habits />
          </Match>
          <Match when={screen() === 'shop'}>
            <Shop />
          </Match>
          <Match when={screen() === 'meals'}>
            <Meals />
          </Match>
          <Match when={screen() === 'recipes'}>
            <Recipes />
          </Match>
          <Match when={screen() === 'home'}>
            <Home />
          </Match>
          <Match when={screen() === 'settings'}>
            <Settings />
          </Match>
        </Switch>
      </main>
      <StatusLine />
      <Show when={details()}>{(d) => <Details target={d()} />}</Show>
      <Overlays />
    </div>
  )
}

function Nav() {
  return (
    <nav class="nav">
      <div class="tabs">
        <For each={SCREENS}>
          {(s) => (
            <button classList={{ tab: true, active: screen() === s.id }} onClick={() => setScreen(s.id)}>
              <span class="tab-key">{s.key}</span>
              {s.label}
            </button>
          )}
        </For>
      </div>
      <div class="nav-right">
        <button
          classList={{ tab: true, active: screen() === 'settings' }}
          title="Settings (:settings)"
          onClick={() => setScreen('settings')}
        >
          ⚙
        </button>
      </div>
    </nav>
  )
}

/** Changes still waiting to be sent after this long are worth mentioning; shorter is normal debounce. */
const PENDING_SHOWN_AFTER_MS = 30_000

function StatusLine() {
  // the sync indicator stays a dim dot while all is well; words only when something needs attention
  const [now, setNow] = createSignal(Date.now())
  const [online, setOnline] = createSignal(navigator.onLine)
  const [pendingSince, setPendingSince] = createSignal(0)
  onMount(() => {
    const tick = setInterval(() => setNow(Date.now()), 10_000)
    const on = () => setOnline(navigator.onLine)
    window.addEventListener('online', on)
    window.addEventListener('offline', on)
    onCleanup(() => {
      clearInterval(tick)
      window.removeEventListener('online', on)
      window.removeEventListener('offline', on)
    })
  })
  createEffect(() => {
    if (!store.pendingCount) setPendingSince(0)
    else if (!pendingSince()) setPendingSince(Date.now())
  })
  const ago = (t: number) => {
    const min = Math.round((now() - t) / 60_000)
    return min < 1 ? 'just now' : min < 60 ? `${min} min ago` : `${Math.round(min / 60)} h ago`
  }
  const syncLabel = createMemo(() => {
    const st = sync.status()
    if (st === 'off') return null
    if (st === 'error') return { cls: 'err', text: 'sync error', tip: sync.error() || 'Sync failed' }
    if (!online()) return { cls: 'off', text: store.pendingCount ? `offline · ${store.pendingCount} pending` : 'offline', tip: 'Changes are kept here and sent when back online' }
    if (pendingSince() && now() - pendingSince() > PENDING_SHOWN_AFTER_MS)
      return { cls: 'off', text: `${store.pendingCount} pending`, tip: 'Waiting to sync' }
    return { cls: 'quiet', text: '', tip: sync.lastSyncAt() ? `Synced ${ago(sync.lastSyncAt())}` : 'Sync on' }
  })
  return (
    <footer class="status">
      <span class={'mode mode-' + mode().toLowerCase()}>{mode()}</span>
      <Show
        when={line()}
        fallback={
          <>
            <span class="pending-keys">{keymap.pending()}</span>
            <Show
              when={confirmAsk()}
              fallback={
                <Show
                  when={editor() && quickPreview()}
                  fallback={<span class={'status-msg' + (message()?.error ? ' err' : '')}>{message()?.text ?? ''}</span>}
                >
                  {(p) => (
                    <span class="status-msg preview">
                      {p().parts.join(' · ')}
                      <For each={p().problems}>{(x) => <span class="err"> · {x}</span>}</For>
                    </span>
                  )}
                </Show>
              }
            >
              {(c) => (
                <span class="status-msg confirm">
                  {c().text}{' '}
                  <button class="kbd-btn danger" onPointerDown={(e) => e.stopPropagation()} onClick={() => answerConfirm(true)}>
                    y
                  </button>
                  /
                  <button class="kbd-btn" onPointerDown={(e) => e.stopPropagation()} onClick={() => answerConfirm(false)}>
                    n
                  </button>
                </span>
              )}
            </Show>
          </>
        }
      >
        {(l) => <CommandLine line={l()} />}
      </Show>
      <span class="status-right">
        <Show when={!editor() && !line() && !cheatsheet()}>
          <span class="hint">? keys</span>
        </Show>
        <Show when={syncLabel()}>
          {(s) => (
            <button class={'sync sync-' + s().cls} title={s().tip} onClick={() => setScreen('settings')}>
              ●{s().text ? ' ' + s().text : ''}
            </button>
          )}
        </Show>
      </span>
    </footer>
  )
}
