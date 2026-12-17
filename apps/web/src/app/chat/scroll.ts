// Chat scroll helpers (PS-59). Pure so the behaviour is pinned without a browser.
//
// The old code scrolled to the bottom on every new timeline item, which yanked
// the view while the reader was partway up the thread. Now a new item scrolls
// only when the reader is already near the bottom; otherwise it shows a pill
// that jumps there when tapped.

export const NEAR_BOTTOM_PX = 80;

/** True when the viewport is within `threshold` px of the bottom of the scroll. */
export function isNearBottom(
  scrollTop: number,
  clientHeight: number,
  scrollHeight: number,
  threshold: number = NEAR_BOTTOM_PX
): boolean {
  if (!Number.isFinite(scrollTop) || !Number.isFinite(clientHeight) || !Number.isFinite(scrollHeight)) {
    return true;
  }
  return scrollHeight - scrollTop - clientHeight <= threshold;
}

export type PillEvent = "item" | "scroll" | "dismiss";

/**
 * The "New message" pill state after one event.
 * - `item`: a new timeline item arrived; show the pill unless the reader is near the bottom.
 * - `scroll`: the reader scrolled; reaching the bottom clears it, staying up leaves it alone.
 * - `dismiss`: the pill was tapped, the thread changed, or the user sent a message.
 */
export function nextPill(shown: boolean, event: PillEvent, near = false): boolean {
  if (event === "item") return !near;
  if (event === "scroll") return near ? false : shown;
  return false;
}
