import { onMount } from 'solid-js'
import { local } from '../core/local'
import { setLine, type LinePrompt } from './state'

const [history, setHistory] = local<string[]>('cmdHistory', [])

export function CommandLine(props: { line: LinePrompt }) {
  let input!: HTMLInputElement
  let closed = false
  let hist = -1
  const close = (value: string | null) => {
    if (closed) return
    closed = true
    const l = props.line
    setLine(null)
    if (value !== null && l.kind === 'command' && value.trim()) {
      setHistory([value, ...history().filter((h) => h !== value)].slice(0, 50))
    }
    l.done(value)
  }
  onMount(() => {
    input.focus()
    input.select()
  })
  const prefix = () => (props.line.kind === 'command' ? ':' : props.line.kind === 'search' ? '/' : '')
  return (
    <div class="cmdline">
      {props.line.label && <span class="cmd-label">{props.line.label}</span>}
      <span class="cmd-prefix">{prefix()}</span>
      <input
        ref={input}
        value={props.line.initial}
        spellcheck={false}
        onKeyDown={(e) => {
          e.stopPropagation()
          if (e.key === 'Enter') {
            e.preventDefault()
            close(input.value)
          } else if (e.key === 'Escape' || (e.key === 'c' && e.ctrlKey)) {
            e.preventDefault()
            close(null)
          } else if (e.key === 'Backspace' && input.value === '' && props.line.kind !== 'prompt') {
            e.preventDefault()
            close(null)
          } else if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && props.line.kind === 'command') {
            e.preventDefault()
            const h = history()
            hist = Math.max(-1, Math.min(h.length - 1, hist + (e.key === 'ArrowUp' ? 1 : -1)))
            input.value = hist < 0 ? '' : h[hist]!
          }
        }}
        onBlur={() => close(null)}
      />
    </div>
  )
}
