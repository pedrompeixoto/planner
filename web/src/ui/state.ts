// UI state shared across screens.

import type { LocalDate } from '@planner/shared'
import { createSignal } from 'solid-js'
import { today } from '../core/clock'
import { local } from '../core/local'
import type { Scope } from '../domain/agenda-ops'

export type Screen = 'today' | 'todo' | 'agenda' | 'habits' | 'settings'
export const SCREENS: { id: Screen; key: string; label: string }[] = [
  { id: 'today', key: '1', label: 'Today' },
  { id: 'todo', key: '2', label: 'Todo' },
  { id: 'agenda', key: '3', label: 'Agenda' },
  { id: 'habits', key: '4', label: 'Habits' },
]

export const [screen, setScreenRaw] = local<Screen>('screen', 'today')
export function setScreen(s: Screen) {
  if (screen() !== s) setScreenRaw(s)
}

// ---- status line message -----------------------------------------------------

const [message, setMessage] = createSignal<{ text: string; error: boolean } | null>(null)
export { message }
let msgTimer: ReturnType<typeof setTimeout> | undefined
export function flash(text: string, error = false) {
  setMessage({ text, error })
  clearTimeout(msgTimer)
  msgTimer = setTimeout(() => setMessage(null), error ? 5000 : 2500)
}

// ---- inline editor (insert mode) -----------------------------------------------

export interface Editor {
  key: string
  text: string
  caret: 'start' | 'end' | 'all'
  placeholder?: string
  save: (text: string) => void
  cancel?: () => void
  /** every keystroke's text, for live previews */
  onInput?: (text: string) => void
}
export const [editor, setEditor] = createSignal<Editor | null>(null)

// ---- command line: commands, search, and prompts ------------------------------

export interface LinePrompt {
  kind: 'command' | 'search' | 'prompt'
  label: string
  initial: string
  done: (value: string | null) => void
}
export const [line, setLine] = createSignal<LinePrompt | null>(null)

export function askText(label: string, initial = ''): Promise<string | null> {
  return new Promise((resolve) => {
    setLine({ kind: 'prompt', label, initial, done: resolve })
  })
}

// ---- scope prompt for recurring items -----------------------------------------

export const [scopeAsk, setScopeAsk] = createSignal<{ label: string; resolve: (s: Scope | null) => void } | null>(null)
export function askScope(label = 'Repeating event — apply to:'): Promise<Scope | null> {
  return new Promise((resolve) => setScopeAsk({ label, resolve }))
}

// ---- y/n confirmation (deletes) ----------------------------------------------------

export const [confirmAsk, setConfirmAsk] = createSignal<{ text: string; resolve: (ok: boolean) => void } | null>(null)
/** Status-line `text (y/n)`: only `y` says yes, any other key says no. */
export function askConfirm(text: string): Promise<boolean> {
  return new Promise((resolve) => setConfirmAsk({ text, resolve }))
}

// ---- overlays -----------------------------------------------------------------

export const [cheatsheet, setCheatsheet] = createSignal(false)
export type DetailsTarget = { kind: 'task'; id: string } | { kind: 'agenda'; key: string }
export const [details, setDetails] = createSignal<DetailsTarget | null>(null)

export type Mode = 'NORMAL' | 'INSERT' | 'COMMAND' | 'SEARCH'
export const mode = (): Mode => {
  const l = line()
  if (l) return l.kind === 'search' ? 'SEARCH' : 'COMMAND'
  if (editor() || details()) return 'INSERT'
  return 'NORMAL'
}

// ---- per-screen state ---------------------------------------------------------

export const [agendaDate, setAgendaDate] = createSignal<LocalDate>(today())
export const [agendaWeek, setAgendaWeek] = local<boolean>('agendaWeek', false)
export const [folded, setFoldedRaw] = local<string[]>('folded', [])
export const [showArchive, setShowArchive] = createSignal(false)

export const [lastSearch, setLastSearch] = createSignal('')
