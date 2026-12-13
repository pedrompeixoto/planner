import { afterEach, describe, expect, it, vi } from 'vitest'
import { Keymap, parseKeys, tokenOf } from '../src/keys/keymap'

const ev = (key: string, mods: Partial<KeyboardEvent> = {}) =>
  ({ key, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...mods }) as KeyboardEvent

describe('parsing', () => {
  it('parses vim notation', () => {
    expect(parseKeys('gg')).toEqual(['g', 'g'])
    expect(parseKeys('<C-d>')).toEqual(['C-d'])
    expect(parseKeys('z<Space>')).toEqual(['z', 'Space'])
    expect(parseKeys('<')).toEqual(['<'])
    expect(parseKeys('>')).toEqual(['>'])
  })
  it('turns events into tokens', () => {
    expect(tokenOf(ev('j'))).toBe('j')
    expect(tokenOf(ev('G', { shiftKey: true }))).toBe('G')
    expect(tokenOf(ev('d', { ctrlKey: true }))).toBe('C-d')
    expect(tokenOf(ev('Escape'))).toBe('Esc')
    expect(tokenOf(ev('Tab', { shiftKey: true }))).toBe('S-Tab')
    expect(tokenOf(ev('r', { metaKey: true }))).toBe(null)
    expect(tokenOf(ev('Shift'))).toBe(null)
  })
})

describe('dispatch', () => {
  afterEach(() => vi.useRealTimers())

  function setup() {
    const km = new Keymap()
    const log: string[] = []
    const b = (keys: string) => ({ keys, desc: keys, run: (c: number | null) => log.push(`${keys}:${c}`) })
    km.push({ id: 'global', bindings: ['j', 'gg', 'dd', 'x', '1', '2', '<C-d>'].map(b) })
    return { km, log, b }
  }

  it('runs single keys and sequences', () => {
    const { km, log } = setup()
    km.press('j')
    km.press('g')
    expect(km.pending()).toBe('g')
    km.press('g')
    km.press('C-d')
    expect(log).toEqual(['j:null', 'gg:null', '<C-d>:null'])
    expect(km.pending()).toBe('')
  })

  it('counts start with unbound digits; bound digits run', () => {
    const { km, log } = setup()
    km.press('5')
    km.press('j')
    km.press('1')
    km.press('9')
    km.press('1')
    km.press('2')
    km.press('x')
    km.press('3')
    km.press('d')
    km.press('d')
    expect(log).toEqual(['j:5', '1:null', 'x:912', 'dd:3'])
  })

  it('unknown keys clear the pending state', () => {
    const { km, log } = setup()
    km.press('g')
    expect(km.press('q')).toBe(true)
    km.press('g')
    km.press('g')
    expect(log).toEqual(['gg:null'])
    expect(km.press('q')).toBe(false)
  })

  it('sequences time out', () => {
    vi.useFakeTimers()
    const { km, log } = setup()
    km.press('d')
    vi.advanceTimersByTime(1100)
    km.press('d')
    expect(log).toEqual([])
    expect(km.pending()).toBe('d')
  })

  it('upper layers shadow lower ones; modal layers hide them', () => {
    const { km, log, b } = setup()
    const pop = km.push({ id: 'screen', bindings: [{ ...b('j'), run: () => log.push('screen-j') }] })
    km.press('j')
    km.press('x')
    const popModal = km.push({ id: 'prompt', modal: true, bindings: [b('t')] })
    expect(km.press('x')).toBe(false)
    km.press('t')
    popModal()
    pop()
    km.press('j')
    expect(log).toEqual(['screen-j', 'x:null', 't:null', 'j:null'])
  })
})
