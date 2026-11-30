// Topic drift (PS-11). Design: docs/design/threads.md ("Topic drift is
// deterministic").
//
// A thread that has moved somewhere else wastes the owner's 3-thread budget, so
// the chat offers "start a fresh thread?" — but only as a question, never as a
// move. The check is token-set overlap between the new message and the thread's
// own context (its rolling summary plus the last three messages), with stop
// words removed. It is deliberately NOT a model call: the free tier is ~250
// requests a day and a suggestion the owner can dismiss must not spend one.
//
// Nothing here is React or Supabase, so the rule can be tested on its own.

/** Words that say nothing about a topic. Kept small on purpose: a broad list
 *  would also erase real subject words ("rate", "store", "use"). */
const STOP_WORDS = new Set([
  "a", "about", "after", "again", "all", "also", "am", "an", "and", "any",
  "are", "as", "at", "be", "because", "been", "before", "being", "both", "but",
  "by", "can", "could", "did", "do", "does", "doing", "down", "during", "each",
  "few", "for", "from", "further", "get", "got", "had", "has", "have", "he",
  "her", "here", "hers", "him", "his", "how", "i", "if", "in", "into", "is",
  "it", "its", "just", "know", "let", "like", "lot", "made", "make", "many",
  "may", "me", "might", "mine", "more", "most", "much", "must", "my", "need",
  "no", "nor", "not", "now", "of", "off", "on", "once", "one", "only", "or",
  "other", "our", "ours", "out", "over", "own", "please", "put", "really",
  "said", "same", "say", "see", "shall", "she", "should", "so", "some", "such",
  "tell", "than", "thank", "thanks", "that", "the", "their", "them", "then",
  "there", "these", "they", "thing", "things", "think", "this", "those",
  "through", "time", "times", "to", "today", "tomorrow", "too", "under",
  "until", "up", "us", "use", "used", "using", "very", "want", "was", "we",
  "were", "what", "when", "where", "which", "while", "who", "whom", "why",
  "will", "with", "would", "yes", "yesterday", "you", "your", "yours",
]);

const WORD = /[a-z][a-z0-9']*/g;

/**
 * The words in `text` that could name a topic: lowercased, no stop words, no
 * words under three letters (so "to" and "is" never count). A possessive is the
 * same word as the noun it hangs off.
 */
export function contentWords(text: string): string[] {
  const found = text.toLowerCase().match(WORD) ?? [];
  const words: string[] = [];
  for (const raw of found) {
    const word = raw.replace(/'s$/, "");
    if (word.length < 3 || STOP_WORDS.has(word)) continue;
    words.push(word);
  }
  return words;
}

/** A message with fewer distinct content words is not evidence of anything. */
export const MIN_MESSAGE_WORDS = 4;

/**
 * Share of the message's content words that the thread has already used.
 * One in five is the line: below it the message is mostly new vocabulary, which
 * is what a fresh subject looks like. Tuned on the six fixtures in
 * tests/drift.test.ts; there is no real history to tune against yet.
 */
export const OVERLAP_THRESHOLD = 0.2;

export type DriftResult = {
  /** True only when there is enough context to judge and the overlap is low. */
  drifting: boolean;
  /** shared / distinct content words in the message; 0 when not judged. */
  overlap: number;
  /** Distinct content words in the message. */
  words: number;
  /** The words the thread already knew. */
  shared: string[];
};

/**
 * Would `message` be a new topic for a thread whose context reads `context`?
 *
 * Not judged — and so never suggested — when the thread has no context yet (a
 * first message cannot drift from nothing) or the message is too short to tell
 * ("and the rate?").
 */
export function topicDrift(message: string, context: string[]): DriftResult {
  const messageWords = new Set(contentWords(message));
  const seen = new Set(context.flatMap((part) => contentWords(part)));
  const shared = [...messageWords].filter((word) => seen.has(word));
  const words = messageWords.size;

  if (words < MIN_MESSAGE_WORDS || seen.size === 0) {
    return { drifting: false, overlap: 0, words, shared };
  }

  const overlap = shared.length / words;
  return { drifting: overlap < OVERLAP_THRESHOLD, overlap, words, shared };
}
