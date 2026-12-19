import { onMount } from 'solid-js'
import { setEditor, type Editor } from './state'

/** Insert mode: Enter or Esc saves, Ctrl-c cancels, blur saves. With `again`, Enter saves and stays open. */
export function InlineEdit(props: { editor: Editor; class?: string }) {
  let input!: HTMLInputElement
  let closed = false
  const close = (save: boolean) => {
    if (closed) return
    closed = true
    const e = props.editor
    setEditor(null)
    if (save) e.save(input.value)
    else e.cancel?.()
  }
  onMount(() => {
    input.focus({ preventScroll: true })
    const n = input.value.length
    if (props.editor.caret === 'start') input.setSelectionRange(0, 0)
    else if (props.editor.caret === 'end') input.setSelectionRange(n, n)
    else input.select()
  })
  return (
    <input
      ref={input}
      class={'inline-edit ' + (props.class ?? '')}
      value={props.editor.caret === 'all' ? '' : props.editor.text}
      placeholder={props.editor.placeholder}
      spellcheck={false}
      onInput={(e) => props.editor.onInput?.(e.currentTarget.value)}
      onKeyDown={(e) => {
        e.stopPropagation()
        const ed = props.editor
        if (e.key === 'Enter' && ed.again && input.value.trim()) {
          e.preventDefault()
          ed.save(input.value)
          input.value = ''
          ed.onInput?.('')
        } else if (e.key === 'Tab' && ed.complete) {
          const v = ed.complete(input.value)
          e.preventDefault()
          if (v !== null) {
            input.value = v
            ed.onInput?.(v)
          }
        } else if (e.key === 'Enter' || e.key === 'Escape') {
          e.preventDefault()
          close(true)
        } else if (e.key === 'c' && e.ctrlKey) {
          e.preventDefault()
          close(false)
        }
      }}
      onBlur={() => close(true)}
    />
  )
}
