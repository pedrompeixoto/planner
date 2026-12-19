/** "Has notes" marker: a small page icon instead of the cryptic ≡. */
export function NotesIcon() {
  return (
    <span class="has-notes" title="Has notes" aria-label="Has notes">
      <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round">
        <path d="M2.5 1.5h5l2 2v7h-7z M4.5 5.5h3 M4.5 7.5h3" />
      </svg>
    </span>
  )
}
