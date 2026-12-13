// Small pointer-drag engine (spec/drag-and-drop.md): Pointer Events + pointer capture,
// one update per animation frame, Esc cancels, auto-scroll near the edges.
// Callers measure what they need at start and move things with transforms only.

export interface DragMove {
  x: number
  y: number
  dx: number
  dy: number
  shift: boolean
}

export interface DragHandlers {
  /** called once the pointer has moved past the threshold */
  start?: (m: DragMove) => void
  move: (m: DragMove) => void
  drop: (m: DragMove) => void
  cancel?: () => void
  /** scroll containers to auto-scroll when the pointer nears their edges */
  scrollers?: HTMLElement[]
}

const THRESHOLD = 5
const EDGE = 48
const MAX_SPEED = 18

export let dragging = false

export function startDrag(e: PointerEvent, h: DragHandlers) {
  if (e.button !== 0 || (e.target as HTMLElement).closest('input,textarea,button,select')) return
  const el = e.currentTarget as HTMLElement
  const x0 = e.clientX
  const y0 = e.clientY
  const id = e.pointerId
  let started = false
  let last: DragMove = { x: x0, y: y0, dx: 0, dy: 0, shift: e.shiftKey }
  let frame = 0
  let scrollFrame = 0

  const schedule = () => {
    if (frame) return
    frame = requestAnimationFrame(() => {
      frame = 0
      if (started) h.move(last)
    })
  }

  const autoScroll = () => {
    scrollFrame = 0
    if (!started) return
    let moved = false
    for (const s of h.scrollers ?? []) {
      const r = s.getBoundingClientRect()
      let v = 0
      if (last.y < r.top + EDGE) v = -Math.ceil(((r.top + EDGE - last.y) / EDGE) * MAX_SPEED)
      else if (last.y > r.bottom - EDGE) v = Math.ceil(((last.y - (r.bottom - EDGE)) / EDGE) * MAX_SPEED)
      if (v) {
        const before = s.scrollTop
        s.scrollTop += v
        moved ||= s.scrollTop !== before
      }
    }
    if (moved) h.move(last)
    scrollFrame = requestAnimationFrame(autoScroll)
  }

  const onMove = (ev: PointerEvent) => {
    if (ev.pointerId !== id) return
    last = { x: ev.clientX, y: ev.clientY, dx: ev.clientX - x0, dy: ev.clientY - y0, shift: ev.shiftKey }
    if (!started) {
      if (Math.abs(last.dx) < THRESHOLD && Math.abs(last.dy) < THRESHOLD) return
      started = true
      dragging = true
      el.setPointerCapture?.(id)
      document.body.classList.add('is-dragging')
      h.start?.(last)
      scrollFrame = requestAnimationFrame(autoScroll)
    }
    schedule()
  }

  const end = (ok: boolean) => {
    window.removeEventListener('pointermove', onMove)
    window.removeEventListener('pointerup', onUp)
    window.removeEventListener('pointercancel', onCancel)
    window.removeEventListener('keydown', onKey, true)
    cancelAnimationFrame(frame)
    cancelAnimationFrame(scrollFrame)
    document.body.classList.remove('is-dragging')
    if (!started) return
    dragging = false
    if (ok) h.drop(last)
    else h.cancel?.()
  }
  const onUp = (ev: PointerEvent) => ev.pointerId === id && end(true)
  const onCancel = (ev: PointerEvent) => ev.pointerId === id && end(false)
  const onKey = (ev: KeyboardEvent) => {
    if (ev.key === 'Escape' && started) {
      ev.preventDefault()
      ev.stopPropagation()
      end(false)
    } else if (ev.key === 'Shift') {
      last = { ...last, shift: true }
      schedule()
    }
  }

  window.addEventListener('pointermove', onMove)
  window.addEventListener('pointerup', onUp)
  window.addEventListener('pointercancel', onCancel)
  window.addEventListener('keydown', onKey, true)
}

/** A floating label that follows the pointer. */
export function ghost(text: string, cls = ''): { el: HTMLDivElement; at: (x: number, y: number) => void; remove: () => void } {
  const el = document.createElement('div')
  el.className = 'drag-ghost ' + cls
  el.textContent = text
  document.body.appendChild(el)
  return {
    el,
    at: (x, y) => {
      el.style.transform = `translate3d(${x + 12}px, ${y - 14}px, 0)`
    },
    remove: () => el.remove(),
  }
}
