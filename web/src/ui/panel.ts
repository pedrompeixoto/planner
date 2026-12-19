/** Keys inside a side panel: Esc and Ctrl/Cmd+Enter close it; nothing reaches the screen below. */
export function panelKeys(close: () => void) {
  return (e: KeyboardEvent) => {
    e.stopPropagation()
    if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) {
      e.preventDefault()
      close()
    }
  }
}
