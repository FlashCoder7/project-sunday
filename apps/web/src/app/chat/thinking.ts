/* PS-78: the thinking-level chip by the composer. Pure: the page applies the
   prefix to the next message only, and the worker already understands /quick
   and /deep (apps/worker/thinking.py). */

export type ThinkingLevel = "auto" | "quick" | "deep";

export const THINKING_OPTIONS: readonly { value: ThinkingLevel; label: string }[] = [
  { value: "auto", label: "Auto" },
  { value: "quick", label: "Quick" },
  { value: "deep", label: "Deep" },
];

const PREFIX: Record<Exclude<ThinkingLevel, "auto">, string> = {
  quick: "/quick",
  deep: "/deep",
};

const THINKING_COMMAND = /^\/(?:quick|deep|think)\b/i;

/** Prefix the next message for Quick or Deep; Auto leaves it untouched. */
export function withThinkingPrefix(text: string, level: ThinkingLevel): string {
  const trimmed = text.trim();
  if (!trimmed || level === "auto") return trimmed;
  // Do not stack a second command if the owner already typed one.
  if (THINKING_COMMAND.test(trimmed)) return trimmed;
  return `${PREFIX[level]} ${trimmed}`;
}
