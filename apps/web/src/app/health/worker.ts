// PS-74: worker build and age from the single mac_heartbeat row. Pure so the
// "older than 3 minutes" threshold and the age wording are testable without a
// database or a ticking clock.

export const WORKER_STALE_MS = 3 * 60_000;

export type Heartbeat = {
  version: string | null;
  last_seen: string | null;
};

export function isHeartbeat(x: unknown): x is Heartbeat {
  if (!x || typeof x !== "object") return false;
  const o = x as Record<string, unknown>;
  return (
    (o.version === null || typeof o.version === "string") &&
    (o.last_seen === null || typeof o.last_seen === "string")
  );
}

/** The running commit, or an honest statement when it was not reported. */
export function buildLabel(version: string | null | undefined): string {
  const value = (version ?? "").trim();
  return value || "Not reported";
}

function timestamp(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  return Number.isFinite(t) ? t : null;
}

/** True when the last heartbeat is missing or older than `limitMs`. */
export function isWorkerStale(
  lastSeen: string | null | undefined,
  now: number,
  limitMs = WORKER_STALE_MS,
): boolean {
  const then = timestamp(lastSeen);
  if (then === null) return true;
  return now - then > limitMs;
}

/** "last seen 2 min ago", with a readable step up for long outages. */
export function lastSeenLabel(lastSeen: string | null | undefined, now: number): string {
  const then = timestamp(lastSeen);
  if (then === null) return "last seen unknown";
  const mins = Math.floor(Math.max(now - then, 0) / 60_000);
  if (mins < 1) return "last seen just now";
  if (mins < 60) return `last seen ${mins} min ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `last seen ${hours} h ago`;
  const days = Math.floor(hours / 24);
  return `last seen ${days} d ago`;
}

/** What the page shows for each failure, kept independent: a failed log read
 *  hides the figures (it says nothing about the day), a failed write keeps them,
 *  and the worker card has its own error whatever the log did. */
export function healthErrors(
  readError: string | null,
  writeError: string | null,
  heartbeatError: string | null,
): { unknown: boolean; error: string | null; workerError: string | null } {
  return { unknown: readError !== null, error: readError ?? writeError, workerError: heartbeatError };
}
