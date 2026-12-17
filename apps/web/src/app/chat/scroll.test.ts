// Run: node --test src/app/chat/scroll.test.ts   (Node 22+, no dependencies)
import { test } from "node:test";
import assert from "node:assert/strict";
import { NEAR_BOTTOM_PX, isNearBottom, nextPill } from "./scroll.ts";

test("at the bottom is near the bottom", () => {
  assert.equal(isNearBottom(900, 600, 1500), true);
});

test("within the threshold still counts as near, beyond it does not", () => {
  assert.equal(isNearBottom(1500 - 600 - NEAR_BOTTOM_PX, 600, 1500), true);
  assert.equal(isNearBottom(1500 - 600 - NEAR_BOTTOM_PX - 1, 600, 1500), false);
  assert.equal(isNearBottom(0, 600, 3000), false);
});

test("a viewport taller than the content is always near the bottom", () => {
  assert.equal(isNearBottom(0, 800, 400), true);
});

test("a new item shows the pill only when the reader is scrolled up", () => {
  assert.equal(nextPill(false, "item", false), true);
  assert.equal(nextPill(false, "item", true), false);
  assert.equal(nextPill(true, "item", true), false);
  assert.equal(nextPill(true, "item", false), true);
});

test("scrolling to the bottom dismisses the pill, scrolling up keeps it", () => {
  assert.equal(nextPill(true, "scroll", true), false);
  assert.equal(nextPill(true, "scroll", false), true);
  assert.equal(nextPill(false, "scroll", false), false);
});

test("dismissing always clears it", () => {
  assert.equal(nextPill(true, "dismiss"), false);
  assert.equal(nextPill(false, "dismiss"), false);
});
