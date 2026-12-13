// Text matching for search: case- and accent-insensitive, every word must appear in the title or notes.

const MARKS = /\p{Mn}+/gu

export function normalize(s: string): string {
  return s.normalize('NFD').replace(MARKS, '').toLowerCase()
}

export function queryWords(query: string): string[] {
  return normalize(query).split(/\s+/).filter(Boolean)
}

export function matchesWords(words: readonly string[], title: string, notes = ''): boolean {
  if (!words.length) return false
  const hay = normalize(title) + '\n' + normalize(notes)
  return words.every((w) => hay.includes(w))
}
