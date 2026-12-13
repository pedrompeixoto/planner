// Common list verbs (j/k, gg/G, x, o/O, i/a/cc, dd, J/K, Enter) shared by screens.

import { onCleanup, onMount } from 'solid-js'
import { keymap, type Binding } from '../keys/keymap'

export interface ListApi {
  len(): number
  cursor(): number
  setCursor(i: number): void
  titleAt(i: number): string
  pageSize?(): number
  /** searches beyond the visible rows (Todo: folded tasks); returns the new cursor */
  searchAll?(query: string, dir: 1 | -1): number | null
  /** appended to "Not found: …" (Agenda: how far it looked) */
  searchScope?: string
  toggle?(count: number): void
  openBelow?(): void
  openAbove?(): void
  edit?(caret: 'start' | 'end' | 'all'): void
  details?(): void
  remove?(count: number): void
  moveBy?(n: number): void
}

let current: ListApi | null = null
export const currentList = () => current

const clamp = (i: number, n: number) => Math.max(0, Math.min(n - 1, i))

export function listBindings(api: ListApi): Binding[] {
  const go = (i: number) => api.len() > 0 && api.setCursor(clamp(i, api.len()))
  const page = () => Math.max(1, Math.floor((api.pageSize?.() ?? 20) / 2))
  const b: Binding[] = [
    { keys: 'j', desc: 'Cursor down', group: 'Move', run: (c) => go(api.cursor() + (c ?? 1)) },
    { keys: 'k', desc: 'Cursor up', group: 'Move', run: (c) => go(api.cursor() - (c ?? 1)) },
    { keys: '<Down>', desc: 'Cursor down', run: (c) => go(api.cursor() + (c ?? 1)) },
    { keys: '<Up>', desc: 'Cursor up', run: (c) => go(api.cursor() - (c ?? 1)) },
    { keys: 'gg', desc: 'First item', group: 'Move', run: (c) => go((c ?? 1) - 1) },
    { keys: 'G', desc: 'Last item', group: 'Move', run: (c) => go(c ? c - 1 : api.len() - 1) },
    { keys: '<C-d>', desc: 'Half page down', group: 'Move', run: () => go(api.cursor() + page()) },
    { keys: '<C-u>', desc: 'Half page up', group: 'Move', run: () => go(api.cursor() - page()) },
  ]
  if (api.toggle) {
    const t = api.toggle
    b.push({ keys: 'x', desc: 'Toggle done', group: 'Edit', run: (c) => t(c ?? 1) })
    b.push({ keys: '<Space>', desc: 'Toggle done', run: (c) => t(c ?? 1) })
  }
  if (api.openBelow) b.push({ keys: 'o', desc: 'New item below', group: 'Edit', run: () => api.openBelow!() })
  if (api.openAbove) b.push({ keys: 'O', desc: 'New item above', group: 'Edit', run: () => api.openAbove!() })
  if (api.edit) {
    const e = api.edit
    b.push({ keys: 'i', desc: 'Edit title (start)', group: 'Edit', run: () => e('start') })
    b.push({ keys: 'a', desc: 'Edit title (end)', group: 'Edit', run: () => e('end') })
    b.push({ keys: 'cc', desc: 'Replace title', group: 'Edit', run: () => e('all') })
  }
  if (api.details) b.push({ keys: '<Enter>', desc: 'Open details', group: 'Edit', run: () => api.details!() })
  if (api.remove) b.push({ keys: 'dd', desc: 'Delete', group: 'Edit', run: (c) => api.remove!(c ?? 1) })
  if (api.moveBy) {
    b.push({ keys: 'J', desc: 'Move item down', group: 'Edit', run: (c) => api.moveBy!(c ?? 1) })
    b.push({ keys: 'K', desc: 'Move item up', group: 'Edit', run: (c) => api.moveBy!(-(c ?? 1)) })
  }
  return b
}

/** Registers a screen's list and key layer while the component is mounted. */
export function useScreenKeys(id: string, api: ListApi | null, extra: Binding[] = []) {
  onMount(() => {
    current = api
    const pop = keymap.push({ id, bindings: [...extra, ...(api ? listBindings(api) : [])] })
    onCleanup(() => {
      pop()
      if (current === api) current = null
    })
  })
}

/** Next index (after/before the cursor, wrapping) whose title contains `query`. */
export function findIn(api: ListApi, query: string, dir: 1 | -1): number | null {
  const q = query.toLowerCase()
  const n = api.len()
  for (let s = 1; s <= n; s++) {
    const i = (((api.cursor() + dir * s) % n) + n) % n
    if (api.titleAt(i).toLowerCase().includes(q)) return i
  }
  return null
}
