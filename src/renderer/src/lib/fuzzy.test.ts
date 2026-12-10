import { describe, expect, it } from 'vitest'
import { fuzzyMatch, rankByTitle } from './fuzzy'

// Quick Open's fuzzy title match: a subsequence match, scored so that exact
// and prefix matches come first, then word starts and contiguous runs.

const score = (query: string, text: string): number | null => fuzzyMatch(query, text)?.score ?? null

describe('fuzzyMatch', () => {
  it('matches when the query is a subsequence of the text, in any case', () => {
    expect(score('ntky', 'Notes on Kyoto')).not.toBeNull()
    expect(score('NOTES', 'notes on kyoto')).not.toBeNull()
  })

  it('does not match when a letter is missing or out of order', () => {
    expect(score('kyotx', 'Notes on Kyoto')).toBeNull()
    expect(score('otn', 'Notes')).toBeNull()
  })

  it('an empty query matches everything with score 0', () => {
    expect(fuzzyMatch('', 'Anything')).toEqual({ score: 0, positions: [] })
  })

  it('reports the matched positions, preferring word starts', () => {
    expect(fuzzyMatch('nk', 'Notes on Kyoto')?.positions).toEqual([0, 9])
    expect(fuzzyMatch('kyo', 'Tokyo Kyoto')?.positions).toEqual([6, 7, 8])
  })

  it('ranks exact above prefix above word start above inner text', () => {
    const exact = score('kyoto', 'Kyoto')!
    const prefix = score('kyoto', 'Kyoto Notes')!
    const wordStart = score('kyoto', 'Notes on Kyoto')!
    const inner = score('kyoto', 'Tokyokyoto')!
    expect(exact).toBeGreaterThan(prefix)
    expect(prefix).toBeGreaterThan(wordStart)
    expect(wordStart).toBeGreaterThan(inner)
  })

  it('ranks a contiguous run above scattered letters', () => {
    expect(score('lake', 'A lake walk')!).toBeGreaterThan(score('lake', 'Late kettle')!)
  })

  it('ranks word-start letters above inner letters', () => {
    expect(score('gp', 'Garden Plan')!).toBeGreaterThan(score('gp', 'Grape')!)
  })
})

describe('rankByTitle', () => {
  const items = [
    { id: 1, title: 'Tokyo food' },
    { id: 2, title: 'Notes on Kyoto' },
    { id: 3, title: 'Kyoto' },
    { id: 4, title: 'Rain' },
    { id: 5, title: '' }
  ]

  it('keeps the given order for an empty query', () => {
    expect(rankByTitle('', items).map((r) => r.item.id)).toEqual([1, 2, 3, 4, 5])
    expect(rankByTitle('   ', items).map((r) => r.item.id)).toEqual([1, 2, 3, 4, 5])
  })

  it('drops non-matches and puts the best match first', () => {
    expect(rankByTitle('kyoto', items).map((r) => r.item.id)).toEqual([3, 2])
  })

  it('keeps the given order between equal scores', () => {
    const twins = [
      { id: 7, title: 'Draft' },
      { id: 8, title: 'Draft' }
    ]
    expect(rankByTitle('draft', twins).map((r) => r.item.id)).toEqual([7, 8])
  })

  it('matches an empty title as Untitled', () => {
    expect(rankByTitle('untit', items).map((r) => r.item.id)).toEqual([5])
  })
})
