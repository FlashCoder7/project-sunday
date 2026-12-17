// PS-72: cut long error text to a readable length, keeping the original length
// so the expand control can tell the reader how much there is.

export const ERROR_CLAMP = 300;

export type CutText = {
  /** The text to show now: the original, or the first `limit` chars plus an ellipsis. */
  text: string;
  /** True when the original was longer than `limit`. */
  clipped: boolean;
  /** Length of the original text, not the shortened one. */
  length: number;
};

/** Cut `text` to at most `limit` characters plus an ellipsis when it is longer. */
export function cutText(text: string, limit = ERROR_CLAMP): CutText {
  const length = text.length;
  if (length <= limit) return { text, clipped: false, length };
  return { text: `${text.slice(0, limit)}…`, clipped: true, length };
}
