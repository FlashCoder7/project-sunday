// Run: node --test src/app/health/worker.test.ts   (Node 22+, no dependencies)
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  WORKER_STALE_MS,
  buildLabel,
  healthErrors,
  isHeartbeat,
  isWorkerStale,
  lastSeenLabel,
} from "./worker.ts";

const NOW = Date.parse("2026-12-17T10:00:00Z");
const ago = (ms: number) => new Date(NOW - ms).toISOString();

test("the build is the reported version, or an honest fallback", () => {
  assert.equal(buildLabel("abc1234"), "abc1234");
  assert.equal(buildLabel("  abc1234+dirty (main)  "), "abc1234+dirty (main)");
  assert.equal(buildLabel(null), "Not reported");
  assert.equal(buildLabel("   "), "Not reported");
});

test("stale means older than three minutes, not equal to it", () => {
  assert.equal(WORKER_STALE_MS, 180_000);
  assert.equal(isWorkerStale(ago(WORKER_STALE_MS), NOW), false);
  assert.equal(isWorkerStale(ago(WORKER_STALE_MS + 1), NOW), true);
  assert.equal(isWorkerStale(ago(30_000), NOW), false);
});

test("a missing or unreadable heartbeat is stale", () => {
  assert.equal(isWorkerStale(null, NOW), true);
  assert.equal(isWorkerStale("not a date", NOW), true);
});

test("age reads in minutes first, then hours and days", () => {
  assert.equal(lastSeenLabel(ago(30_000), NOW), "last seen just now");
  assert.equal(lastSeenLabel(ago(60_000), NOW), "last seen 1 min ago");
  assert.equal(lastSeenLabel(ago(2 * 60_000 + 59_000), NOW), "last seen 2 min ago");
  assert.equal(lastSeenLabel(ago(60 * 60_000), NOW), "last seen 1 h ago");
  assert.equal(lastSeenLabel(ago(25 * 60 * 60_000), NOW), "last seen 1 d ago");
  assert.equal(lastSeenLabel(null, NOW), "last seen unknown");
  assert.equal(lastSeenLabel("not a date", NOW), "last seen unknown");
  // A clock that is slightly ahead reads as just now, never negative minutes.
  assert.equal(lastSeenLabel(new Date(NOW + 5000).toISOString(), NOW), "last seen just now");
});

test("heartbeat rows must carry both fields as strings or null", () => {
  assert.equal(isHeartbeat({ version: "abc", last_seen: ago(1000) }), true);
  assert.equal(isHeartbeat({ version: null, last_seen: null }), true);
  assert.equal(isHeartbeat({ version: 12, last_seen: null }), false);
  assert.equal(isHeartbeat({ version: "abc" }), false);
  assert.equal(isHeartbeat(null), false);
});

test("heartbeat ok + log read fails: figures hide, worker card unaffected", () => {
  assert.deepEqual(healthErrors("Could not load today's log: x", null, null), {
    unknown: true, error: "Could not load today's log: x", workerError: null,
  });
});

test("heartbeat fails + log write fails: figures stay, both errors shown", () => {
  assert.deepEqual(healthErrors(null, "Could not save that: y", "Could not load worker status: z"), {
    unknown: false, error: "Could not save that: y", workerError: "Could not load worker status: z",
  });
});

test("read and write both fail: the read error wins and figures hide", () => {
  assert.deepEqual(healthErrors("r", "w", null), { unknown: true, error: "r", workerError: null });
});
