// PS-73: chat tells the reader when a reply is slow or when the turn ended with
// a loop_break. Pure copy and predicates so both are pinned without a browser.

export const SLOW_REPLY_MS = 20_000;
export const SLOW_REPLY_TEXT = "Still working, this is taking longer than usual";
export const FAILED_REPLY_TEXT = "I hit a problem on the way; details are in Traces";
export const TRACES_HREF = "/traces";

/** The slow line shows only while the user's message is still unanswered. */
export function showSlowReply(pending: boolean, waited: boolean): boolean {
  return pending && waited;
}

/** The failed line shows under the answer once the turn wrote a loop_break. */
export function showFailedReply(hasReply: boolean, loopBreak: boolean): boolean {
  return hasReply && loopBreak;
}

/** Rows from `agent_turns` end a turn with a problem when any is a loop_break.
 *  A write-tier halt is also a loop_break, but it is the normal "waiting for your
 *  approval" stop, not a problem. */
export function hasLoopBreak(rows: readonly { type: string; error?: string | null }[]): boolean {
  return rows.some((row) => row.type === "loop_break" && row.error !== "write-tier-halt");
}
