// Board helpers (PS-23). No React, no Supabase: the sorting and the freshness
// rules are testable on their own, and the security rule lives in one place —
// everything in board_items is untrusted internet text, so it is only ever
// rendered as a plain string, and only an https:// url becomes a link.

import type { VoteMap } from "./feedback";

export type BoxKind = "fx" | "policy" | "watchlist" | "tech" | "space";

export type Box = {
  id: string;
  slug: string;
  title: string;
  kind: BoxKind;
  sort_order: number;
  enabled: boolean;
  stale_after_minutes: number;
  last_fetched_at: string | null;
  last_error: string | null;
};

export type Item = {
  id: string;
  source: string;
  title: string;
  url: string | null;
  published_at: string | null;
  fetched_at: string;
  /** Structured values a fetcher stored (rates, symbols). Untrusted, like the rest. */
  payload?: Record<string, unknown>;
};

export type Summary = { summary: string; generated_at: string | null };

export type Tile = { box: Box; items: Item[]; summary: Summary | null; votes: VoteMap };

/** Always shown on the Watchlist tile: prices and headlines are not advice. */
export const NOT_ADVICE = "Information, not financial advice";

const KINDS: BoxKind[] = ["fx", "policy", "watchlist", "tech", "space"];

export function isBox(x: unknown): x is Box {
  if (!x || typeof x !== "object") return false;
  const o = x as Record<string, unknown>;
  return (
    typeof o.id === "string" &&
    typeof o.title === "string" &&
    typeof o.sort_order === "number" &&
    KINDS.includes(o.kind as BoxKind) &&
    typeof o.stale_after_minutes === "number" &&
    (o.last_fetched_at === null || typeof o.last_fetched_at === "string") &&
    (o.last_error === null || typeof o.last_error === "string")
  );
}

export function isItem(x: unknown): x is Item {
  if (!x || typeof x !== "object") return false;
  const o = x as Record<string, unknown>;
  return (
    typeof o.id === "string" &&
    typeof o.title === "string" &&
    (o.url === null || typeof o.url === "string") &&
    (o.published_at === null || typeof o.published_at === "string") &&
    typeof o.fetched_at === "string"
  );
}

export function isSummary(x: unknown): x is Summary {
  if (!x || typeof x !== "object") return false;
  const o = x as Record<string, unknown>;
  return typeof o.summary === "string" && (o.generated_at === null || typeof o.generated_at === "string");
}

/**
 * Tile position is `sort_order`, never recency — the owner asked for a fixed
 * board, so a tile that updated a minute ago must not jump to the top.
 */
export function orderBoxes(boxes: Box[]): Box[] {
  return [...boxes].sort((a, b) => a.sort_order - b.sort_order || a.title.localeCompare(b.title));
}

export type Freshness = { label: string; stale: boolean };

/** "Updated 12 min ago", or the honest nothing-yet for a box never fetched. */
export function freshness(box: Box, now: number = Date.now()): Freshness {
  if (!box.last_fetched_at) return { label: "Not fetched yet", stale: false };

  const then = new Date(box.last_fetched_at).getTime();
  if (!Number.isFinite(then)) return { label: "Not fetched yet", stale: false };

  const minutes = Math.floor((now - then) / 60_000);
  const elapsed = Math.max(minutes, 0);
  const stale = now - then > box.stale_after_minutes * 60_000;

  if (elapsed < 1) return { label: "Updated just now", stale };
  if (elapsed < 60) return { label: `Updated ${elapsed} min ago`, stale };

  const hours = Math.floor(elapsed / 60);
  if (hours < 24) return { label: `Updated ${hours} h ago`, stale };

  return { label: `Updated ${Math.floor(hours / 24)} d ago`, stale };
}

/** "6 d ago" for an item, without the "Updated" prefix. */
export function shortAge(iso: string | null, now: number = Date.now()): string {
  if (!iso) return "";
  const then = new Date(iso).getTime();
  if (!Number.isFinite(then)) return "";

  const minutes = Math.floor((now - then) / 60_000);
  if (minutes < 60) return `${Math.max(minutes, 1)} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  return `${Math.floor(hours / 24)} d ago`;
}

/**
 * The database constrains url to https:// already; this is the second check,
 * because a row that ever got in another way must not become a javascript: link.
 */
export function safeHttps(url: string | null): string | null {
  if (!url || !/^https:\/\//i.test(url)) return null;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" ? parsed.toString() : null;
  } catch {
    return null;
  }
}

/** The host, shown next to a link because the link text itself is untrusted. */
export function hostOf(url: string): string {
  try {
    return new URL(url).host.replace(/^www\./, "");
  } catch {
    return "";
  }
}

export function isWatchlist(box: Box): boolean {
  return box.kind === "watchlist";
}
