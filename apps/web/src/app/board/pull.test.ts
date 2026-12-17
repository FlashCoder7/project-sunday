// Run: node --test src/app/board/pull.test.ts   (Node 22+)
import { test } from "node:test";
import assert from "node:assert/strict";
import { PULL_LABEL, PULL_MAX, PULL_THRESHOLD, pullDistance, pullPhase } from "./pull.ts";

test("only a downward pull at the top produces distance", () => {
  assert.equal(pullDistance(40, true), 20);
  assert.equal(pullDistance(40, false), 0);
  assert.equal(pullDistance(-40, true), 0);
  assert.equal(pullDistance(Number.NaN, true), 0);
});

test("distance is damped and capped", () => {
  assert.equal(pullDistance(10_000, true), PULL_MAX);
  assert.equal(pullDistance(1000, true), PULL_MAX);
});

test("the phase crosses to ready at the threshold", () => {
  assert.equal(pullPhase(0, false), "idle");
  assert.equal(pullPhase(1, false), "pulling");
  assert.equal(pullPhase(PULL_THRESHOLD - 1, false), "pulling");
  assert.equal(pullPhase(PULL_THRESHOLD, false), "ready");
  assert.equal(pullPhase(PULL_MAX, false), "ready");
});

test("refreshing wins over the pull distance", () => {
  assert.equal(pullPhase(0, true), "refreshing");
  assert.equal(pullPhase(PULL_MAX, true), "refreshing");
});

test("every visible phase has a label", () => {
  assert.equal(PULL_LABEL.idle, "");
  assert.ok(PULL_LABEL.pulling.length > 0);
  assert.ok(PULL_LABEL.ready.length > 0);
  assert.ok(PULL_LABEL.refreshing.length > 0);
});
