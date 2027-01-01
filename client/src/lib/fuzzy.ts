// Small fuzzy matcher for the command palette (v5). No dependency: a
// case-insensitive subsequence match with a score that prefers contiguous runs,
// matches at word starts and matches near the start of the text.

export interface FuzzyMatch {
  score: number;
  /** Indexes in `text` of the matched characters (for highlighting). */
  positions: number[];
}

const WORD_BREAK = /[\s\-_./()[\]]/;

/**
 * Match `query` against `text`. Returns null when the query characters do not
 * all appear in order. An empty query matches everything with score 0.
 *
 * Runs in O(text.length) per call: one greedy left-to-right pass, no
 * backtracking, so a long title or a long query can never stall typing.
 */
export function fuzzyMatch(query: string, text: string): FuzzyMatch | null {
  const q = query.trim().toLowerCase();
  if (!q) return { score: 0, positions: [] };
  const t = text.toLowerCase();

  const positions: number[] = [];
  let score = 0;
  let qi = 0;
  let prev = -2;
  for (let ti = 0; ti < t.length && qi < q.length; ti++) {
    if (t[ti] !== q[qi]) continue;
    let s = 1;
    if (ti === prev + 1) s += 5; // contiguous run
    if (ti === 0 || WORD_BREAK.test(t[ti - 1])) s += 3; // word start
    score += s;
    positions.push(ti);
    prev = ti;
    qi++;
  }
  if (qi < q.length) return null;
  // Prefer matches that start early and texts that are short.
  score -= positions[0] * 0.1;
  score -= t.length * 0.01;
  return { score, positions };
}

/**
 * Score `text` against a query of one or more words. Every word must match on
 * its own (in any order), so "dark theme" finds "Switch to dark theme" and
 * "only preview" finds "View: Preview only". Null when a word does not match.
 */
export function fuzzyScore(query: string, text: string): number | null {
  const words = query.trim().split(/\s+/).filter(Boolean);
  let total = 0;
  for (const word of words) {
    const match = fuzzyMatch(word, text);
    if (!match) return null;
    total += match.score;
  }
  return total;
}

/**
 * Filter and rank `items` by `query`. Stable for equal scores, so the caller's
 * order (e.g. most recently edited first) breaks ties.
 */
export function fuzzyFilter<T>(items: readonly T[], query: string, getText: (item: T) => string): T[] {
  if (!query.trim()) return [...items];
  return items
    .map((item, index) => ({ item, index, score: fuzzyScore(query, getText(item)) }))
    .filter((r): r is { item: T; index: number; score: number } => r.score !== null)
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map((r) => r.item);
}
