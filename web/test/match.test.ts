import { describe, expect, it } from 'vitest'
import { matchesWords, queryWords } from '../src/domain/match'

describe('matchesWords', () => {
  it('needs every word, in title or notes, any order', () => {
    const w = queryWords('Tiles  KITCHEN')
    expect(matchesWords(w, 'Pick kitchen tiles')).toBe(true)
    expect(matchesWords(w, 'Pick tiles', 'for the kitchen')).toBe(true)
    expect(matchesWords(w, 'Pick tiles')).toBe(false)
  })
  it('ignores accents both ways', () => {
    expect(matchesWords(queryWords('cafe'), 'Café com a Ana')).toBe(true)
    expect(matchesWords(queryWords('CAFÉ'), 'cafe')).toBe(true)
  })
  it('an empty query matches nothing', () => {
    expect(matchesWords(queryWords('  '), 'anything')).toBe(false)
  })
})
