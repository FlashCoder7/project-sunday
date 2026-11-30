// Thread helpers for the chat sheet (PS-8).
//
// No React and no Supabase here, so the rules live in one checkable place:
// the database owns the 3-active cap (open_thread refuses a fourth and says
// which thread it would archive), and this file only sorts what comes back and
// turns error slugs into sentences.

export type ThreadStatus = "active" | "archived";

export type Thread = {
  id: string;
  title: string;
  status: ThreadStatus;
  pinned: boolean;
  is_general: boolean;
  last_active_at: string;
  /** The worker's rolling summary; empty until PS-10 has folded anything. It
   *  is read (never written) here as part of the drift context. */
  summary: string;
};

/** Mirrors the cap in the threads_cap trigger. Display only — never enforced here. */
export const THREAD_CAP = 3;

export function isThread(x: unknown): x is Thread {
  if (!x || typeof x !== "object") return false;
  const o = x as Record<string, unknown>;
  return (
    typeof o.id === "string" &&
    typeof o.title === "string" &&
    (o.status === "active" || o.status === "archived") &&
    typeof o.pinned === "boolean" &&
    typeof o.is_general === "boolean" &&
    typeof o.last_active_at === "string" &&
    typeof o.summary === "string"
  );
}

/** One row from `search_threads()`: a thread whose title or a message matched. */
export type ThreadHit = {
  thread_id: string;
  title: string;
  status: ThreadStatus;
  last_active_at: string;
  snippet: string | null;
};

export function isThreadHit(x: unknown): x is ThreadHit {
  if (!x || typeof x !== "object") return false;
  const o = x as Record<string, unknown>;
  return (
    typeof o.thread_id === "string" &&
    typeof o.title === "string" &&
    (o.status === "active" || o.status === "archived") &&
    typeof o.last_active_at === "string" &&
    (o.snippet === null || typeof o.snippet === "string")
  );
}

/**
 * `search_threads()` builds its snippet with ts_headline, which wraps the matched
 * words in <b> tags and passes the rest of the message through unchanged. That
 * text is untrusted — it can contain anything the user typed — so it is floored
 * to plain text here and rendered as React text, never as HTML. Only the
 * highlight is lost; a message cannot smuggle markup into the sheet.
 */
export function plainSnippet(snippet: string | null, fallback = ""): string {
  const text = (snippet ?? "")
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return text || fallback;
}

/**
 * Active first, pinned before unpinned, newest activity first within each
 * group. Pinned first because they are the ones the user chose to keep; the
 * cap never archives them, so they are the stable part of the list.
 */
export function partition(threads: Thread[]): { active: Thread[]; archived: Thread[] } {
  const byRecency = (a: Thread, b: Thread) =>
    b.last_active_at.localeCompare(a.last_active_at) || a.title.localeCompare(b.title);

  const active = threads
    .filter((t) => t.status === "active")
    .sort((a, b) => Number(b.pinned) - Number(a.pinned) || byRecency(a, b));
  const archived = threads.filter((t) => t.status === "archived").sort(byRecency);

  return { active, archived };
}

/** The thread the chat opens on: the most recently active one. */
export function defaultThread(active: Thread[]): Thread | null {
  return active.length > 0 ? active[0] : null;
}

/** "12 min ago" for the tile label. Anything past a week gets a date. */
export function formatRelative(iso: string, now: number = Date.now()): string {
  const then = new Date(iso).getTime();
  if (!Number.isFinite(then)) return "";

  const minutes = Math.floor((now - then) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;

  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h ago`;

  const days = Math.floor(hours / 24);
  if (days < 7) return `${days} d ago`;

  return new Date(then).toLocaleDateString();
}

/**
 * The RPCs raise plain words (`all_threads_pinned`) rather than sentences, so
 * the raw Postgres text is not something to show as-is.
 */
export function threadErrorMessage(message: string): string {
  const m = message.toLowerCase();
  if (m.includes("all_threads_pinned")) {
    return "All 3 threads are pinned, so nothing can be archived. Unpin one first.";
  }
  if (m.includes("thread_cap_exceeded")) {
    return "3 threads are already active. Archive one before starting another.";
  }
  if (m.includes("thread_not_found")) {
    return "That thread no longer exists.";
  }
  if (m.includes("not_authenticated")) {
    return "You are signed out. Refresh and sign in again.";
  }
  return message;
}
