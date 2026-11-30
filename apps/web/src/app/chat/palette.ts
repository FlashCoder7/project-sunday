// Command palette matching (PS-24). Pure, so the order is testable without a
// browser: the palette only ever ranks names it is given.
//
// Deliberately not fuzzy: at 15 to 30 entries, an exact prefix beats a scattered
// subsequence match, and "brd" finding "Board" is not worth the confusion of
// "board" also finding "Browse readings".

/**
 * How well `query` names `label`. Higher is better; -1 means no match.
 *
 * 4 exact, 3 the label starts with it, 2 a word in the label starts with it,
 * 1 it appears inside the label. An empty query matches everything equally.
 */
export function matchScore(label: string, query: string): number {
  const l = label.toLowerCase();
  const q = query.toLowerCase().trim();
  if (!q) return 0;
  if (l === q) return 4;
  if (l.startsWith(q)) return 3;
  if (l.split(/\s+/).some((word) => word.startsWith(q))) return 2;
  if (l.includes(q)) return 1;
  return -1;
}

/** The items whose label matches, best first; ties keep their given order. */
export function rank<T>(items: T[], label: (item: T) => string, query: string): T[] {
  return items
    .map((item, order) => ({ item, order, score: matchScore(label(item), query) }))
    .filter((row) => row.score >= 0)
    .sort((a, b) => b.score - a.score || a.order - b.order)
    .map((row) => row.item);
}

/** Where the arrow keys should land after a keypress, wrapping at both ends. */
export function step(index: number, count: number, delta: number): number {
  if (count <= 0) return 0;
  return (index + delta + count) % count;
}
