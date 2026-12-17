// Board item feedback helpers (PS-52b). Pure logic only: no React, no Supabase.
// A row in board_item_feedback is one user's vote on one board item.

export type Vote = 1 | -1;
export type VoteMap = Record<string, Vote>;

export type VoteRow = { item_id: string; vote: number };

/** Turn the rows from one select into an item_id -> vote map. */
export function votesFromRows(rows: unknown): VoteMap {
  const votes: VoteMap = {};
  if (!Array.isArray(rows)) return votes;
  for (const row of rows) {
    if (!row || typeof row !== "object") continue;
    const { item_id, vote } = row as Partial<VoteRow>;
    if (typeof item_id === "string" && (vote === 1 || vote === -1)) {
      votes[item_id] = vote;
    }
  }
  return votes;
}

/** The current vote for one item, or null when it has none. */
export function voteOf(votes: VoteMap | undefined, itemId: string): Vote | null {
  return votes?.[itemId] ?? null;
}

/** Return a new map with one item set to vote, or cleared when vote is null. */
export function withVote(votes: VoteMap, itemId: string, vote: Vote | null): VoteMap {
  const next = { ...votes };
  if (vote === null) delete next[itemId];
  else next[itemId] = vote;
  return next;
}

/**
 * Tapping the active thumb clears it; tapping the other thumb switches to it.
 * Never mutates the input map.
 */
export function toggleVote(votes: VoteMap, itemId: string, tapped: Vote): VoteMap {
  const next = votes[itemId] === tapped ? null : tapped;
  return withVote(votes, itemId, next);
}
