// Vim-style key dispatcher (spec/keymap-web.md). Synchronous: a key runs its
// command in the same event handler, so the result paints in the next frame.
//
// Layers stack: the top layer is asked first; a `modal` layer hides the ones below.
// Counts: digits form a count unless a digit is bound and no count is pending
// (so `1`–`7` switch screens, and counts like `8j` start with 8 or 9 — see the spec).

import { createSignal } from 'solid-js'

export interface Binding {
  /** vim notation: 'j', 'gg', 'za', '<C-d>', '<Space>', '<Esc>', '<Tab>', '<Enter>' */
  keys: string
  desc: string
  run: (count: number | null) => void
  /** section in the cheatsheet; omit to hide it there */
  group?: string
}

export interface Layer {
  id: string
  bindings: Binding[]
  modal?: boolean
}

export const SEQUENCE_TIMEOUT = 1000

export function parseKeys(keys: string): string[] {
  const out: string[] = []
  for (let i = 0; i < keys.length; i++) {
    if (keys[i] === '<' && keys.length > i + 1) {
      const end = keys.indexOf('>', i + 1)
      if (end > i + 1) {
        out.push(keys.slice(i + 1, end))
        i = end
        continue
      }
    }
    out.push(keys[i]!)
  }
  return out
}

/** KeyboardEvent → token ('j', 'G', 'C-d', 'Esc', 'Space', 'Enter', 'Tab', 'S-Tab'); null = ignore. */
export function tokenOf(e: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>): string | null {
  if (e.metaKey || e.altKey) return null
  const k = e.key
  const named: Record<string, string> = {
    Escape: 'Esc',
    Enter: 'Enter',
    Tab: e.shiftKey ? 'S-Tab' : 'Tab',
    ' ': 'Space',
    ArrowDown: 'Down',
    ArrowUp: 'Up',
    ArrowLeft: 'Left',
    ArrowRight: 'Right',
    Backspace: 'BS',
    Delete: 'Del',
  }
  const base = named[k] ?? (k.length === 1 ? k : null)
  if (base === null) return null
  if (e.ctrlKey) return base.length === 1 ? `C-${base.toLowerCase()}` : `C-${base}`
  return base
}

interface Parsed {
  b: Binding
  seq: string[]
  depth: number
}

export class Keymap {
  private layers: Layer[] = []
  private seq: string[] = []
  private count = ''
  private timer: ReturnType<typeof setTimeout> | undefined
  private pendingSig = createSignal('')
  /** typed count + sequence so far, for the status line */
  readonly pending = this.pendingSig[0]
  private cache: Parsed[] | null = null

  push(layer: Layer): () => void {
    this.layers.push(layer)
    this.cache = null
    return () => {
      const i = this.layers.indexOf(layer)
      if (i >= 0) this.layers.splice(i, 1)
      this.cache = null
    }
  }

  /** Active bindings, top layer first. */
  active(): Parsed[] {
    if (this.cache) return this.cache
    const out: Parsed[] = []
    for (let i = this.layers.length - 1, depth = 0; i >= 0; i--, depth++) {
      const l = this.layers[i]!
      for (const b of l.bindings) out.push({ b, seq: parseKeys(b.keys), depth })
      if (l.modal) break
    }
    return (this.cache = out)
  }

  /** Bindings for the cheatsheet, shadowed ones removed. */
  visible(): Binding[] {
    const seen = new Set<string>()
    const out: Binding[] = []
    for (const p of this.active()) {
      if (seen.has(p.b.keys)) continue
      seen.add(p.b.keys)
      if (p.b.group) out.push(p.b)
    }
    return out
  }

  reset() {
    clearTimeout(this.timer)
    this.seq = []
    this.count = ''
    this.pendingSig[1]('')
  }

  /** Feeds one token. Returns true if it was consumed. */
  press(token: string): boolean {
    clearTimeout(this.timer)
    const all = this.active()

    if (this.seq.length === 0 && /^[0-9]$/.test(token)) {
      const bound = all.some((p) => p.seq.length === 1 && p.seq[0] === token)
      if (this.count !== '' || (!bound && token !== '0')) {
        this.count += token
        this.pendingSig[1](this.count)
        return true
      }
    }

    const seq = [...this.seq, token]
    let exact: Parsed | null = null
    let prefix = false
    for (const p of all) {
      if (p.seq.length < seq.length) continue
      let ok = true
      for (let i = 0; i < seq.length; i++) if (p.seq[i] !== seq[i]) ok = false
      if (!ok) continue
      if (p.seq.length === seq.length) {
        if (!exact || p.depth < exact.depth) exact = p
      } else prefix = true
    }

    if (prefix) {
      this.seq = seq
      this.pendingSig[1](this.count + seq.join(''))
      this.timer = setTimeout(() => {
        const e = exact
        const c = this.takeCount()
        this.reset()
        e?.b.run(c)
      }, SEQUENCE_TIMEOUT)
      return true
    }
    if (exact) {
      const c = this.takeCount()
      this.reset()
      exact.b.run(c)
      return true
    }
    const hadState = this.seq.length > 0 || this.count !== ''
    this.reset()
    return hadState
  }

  private takeCount(): number | null {
    if (this.count === '') return null
    const n = Math.min(parseInt(this.count, 10), 9999)
    return n > 0 ? n : null
  }
}

export const keymap = new Keymap()
