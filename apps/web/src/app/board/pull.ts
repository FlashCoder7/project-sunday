// Board pull-to-refresh helpers (PS-59). Pure arithmetic, pinned by tests.

export const PULL_THRESHOLD = 64;
export const PULL_MAX = 96;
export const PULL_DAMPING = 0.5;

/** Distance (px) the indicator has been pulled, damped and capped. */
export function pullDistance(deltaY: number, atTop: boolean): number {
  if (!atTop || !Number.isFinite(deltaY) || deltaY <= 0) return 0;
  return Math.min(PULL_MAX, Math.round(deltaY * PULL_DAMPING));
}

export type PullPhase = "idle" | "pulling" | "ready" | "refreshing";

export function pullPhase(
  distance: number,
  refreshing: boolean,
  threshold: number = PULL_THRESHOLD
): PullPhase {
  if (refreshing) return "refreshing";
  if (distance <= 0) return "idle";
  return distance >= threshold ? "ready" : "pulling";
}

export const PULL_LABEL: Record<PullPhase, string> = {
  idle: "",
  pulling: "Pull down to refresh",
  ready: "Release to refresh",
  refreshing: "Refreshing…",
};
