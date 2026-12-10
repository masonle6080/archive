// Quick Open's fuzzy title match. The query's letters must appear in the
// title in order (a subsequence), in any case. The score rewards letters at
// word starts and letters in a contiguous run, so "nk" finds "Notes on
// Kyoto". An exact title, then a title that starts with the query, rank
// above any other match.

export interface FuzzyMatch {
  score: number
  /** The index in the text of each query letter, for highlighting. */
  positions: number[]
}

const MATCH = 1
const WORD_START = 8
const FIRST_LETTER = 4
const CONTIGUOUS = 10
// Each letter skipped between two matched letters costs GAP, up to GAP_CAP letters.
const GAP = 2
const GAP_CAP = 3
const PREFIX_BONUS = 500
const EXACT_BONUS = 1000

function isWordStart(text: string, i: number): boolean {
  if (i === 0) return true
  const prev = text[i - 1]
  const here = text[i]
  if (!/[\p{L}\p{N}]/u.test(prev)) return true
  // camelCase: a capital after a lowercase letter.
  return /\p{Ll}/u.test(prev) && /\p{Lu}/u.test(here)
}

/** The best match of `query` in `text`, or null when the letters are not all there in order. */
export function fuzzyMatch(query: string, text: string): FuzzyMatch | null {
  const q = query.toLowerCase()
  // Lowercase per code unit, so indices stay those of `text`.
  const t = text.split('').map((c) => c.toLowerCase())
  const n = q.length
  const m = t.length
  if (n === 0) return { score: 0, positions: [] }
  if (n > m) return null

  const bonus = t.map((_, j) => MATCH + (isWordStart(text, j) ? WORD_START : 0) + (j === 0 ? FIRST_LETTER : 0))
  // best[i][j]: the best score with query letter i at text index j (or -Inf).
  // from[i][j]: the index of letter i-1 on that best path.
  const NONE = Number.NEGATIVE_INFINITY
  const best: number[][] = []
  const from: number[][] = []
  for (let i = 0; i < n; i++) {
    best.push(new Array(m).fill(NONE))
    from.push(new Array(m).fill(-1))
    // The best score of letter i-1 at an index far behind j (a gap of
    // GAP_CAP or more letters, which all cost the same), and where.
    let farBest = NONE
    let farAt = -1
    for (let j = i; j < m; j++) {
      const far = j - 1 - GAP_CAP
      if (i > 0 && far >= 0 && best[i - 1][far] > farBest) {
        farBest = best[i - 1][far]
        farAt = far
      }
      if (t[j] !== q[i]) continue
      if (i === 0) {
        best[i][j] = bonus[j]
        continue
      }
      // Letter i-1 right before j (a contiguous run), a short gap, or far.
      let top = farBest === NONE ? NONE : farBest - GAP * GAP_CAP
      let at = farAt
      for (let gap = GAP_CAP - 1; gap >= 0; gap--) {
        const k = j - 1 - gap
        if (k < 0 || best[i - 1][k] === NONE) continue
        const via = best[i - 1][k] + (gap === 0 ? CONTIGUOUS : -GAP * gap)
        if (via >= top) {
          top = via
          at = k
        }
      }
      if (top === NONE) continue
      best[i][j] = top + bonus[j]
      from[i][j] = at
    }
  }

  let end = -1
  for (let j = 0; j < m; j++) if (best[n - 1][j] !== NONE && (end < 0 || best[n - 1][j] > best[n - 1][end])) end = j
  if (end < 0) return null

  const positions: number[] = new Array(n)
  for (let i = n - 1, j = end; i >= 0; i--) {
    positions[i] = j
    j = from[i][j]
  }
  // Shorter titles win a tie: the match covers more of them.
  let score = best[n - 1][end] - m * 0.01
  const lower = text.toLowerCase()
  if (lower === q) score += EXACT_BONUS
  else if (lower.startsWith(q)) score += PREFIX_BONUS
  return { score, positions }
}

export interface Ranked<T> {
  item: T
  /** The matched letters in the shown title. */
  positions: number[]
}

/** The shown title of an entry: "Untitled" when it has none. */
export function shownTitle(title: string): string {
  return title.trim() || 'Untitled'
}

/**
 * Items whose title matches the query, best first; ties keep the given order.
 * A blank query keeps every item in the given order (recent first, for Quick Open).
 */
export function rankByTitle<T extends { title: string }>(query: string, items: T[]): Ranked<T>[] {
  const q = query.trim()
  if (!q) return items.map((item) => ({ item, positions: [] }))
  const scored: { item: T; positions: number[]; score: number; index: number }[] = []
  items.forEach((item, index) => {
    const match = fuzzyMatch(q, shownTitle(item.title))
    if (match) scored.push({ item, positions: match.positions, score: match.score, index })
  })
  scored.sort((a, b) => b.score - a.score || a.index - b.index)
  return scored.map(({ item, positions }) => ({ item, positions }))
}
