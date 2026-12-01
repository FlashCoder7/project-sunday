// Run: node --test src/app/travel/types.test.ts   (Node 22+, no dependencies)
import { test } from "node:test";
import assert from "node:assert/strict";
import { clock, duration, isDriven, legTone, mapLink } from "./types.ts";

test("a leg's dot is one of three tones, not one per mode", () => {
  assert.equal(legTone("Walk"), "walk");
  assert.equal(legTone("Drive"), "car");
  // A lift still means sitting in a car, so it shares the car tone.
  assert.equal(legTone("Dropped off"), "car");
  assert.equal(legTone("Bus"), "transit");
  assert.equal(legTone("Train"), "transit");
  // An empty mode is still a leg; it must not fall through to nothing.
  assert.equal(legTone(""), "transit");
});

test("only the strategies that use a car count as driven", () => {
  const base = {
    depart: "", arrive: "", duration_min: 0, walk_min: 0, wait_min: 0,
    changes: 0, realtime: false, legs: [],
  };
  assert.equal(isDriven({ ...base, strategy: "drive_direct" }), true);
  assert.equal(isDriven({ ...base, strategy: "park_ride" }), true);
  assert.equal(isDriven({ ...base, strategy: "drop_off" }), true);
  assert.equal(isDriven({ ...base, strategy: "baseline" }), false);
  assert.equal(isDriven({ ...base, strategy: "boarding" }), false);
  assert.equal(isDriven(base), false);
});

test("minutes stop being readable somewhere past an hour", () => {
  assert.equal(duration(45), "45 min");
  assert.equal(duration(0), "0 min");
  assert.equal(duration(60), "1h");
  assert.equal(duration(72), "1h 12m");
  // Rounded, so a 59.6-minute walk reads as an hour rather than "59 min".
  assert.equal(duration(59.6), "1h");
  assert.equal(duration(null), "");
});

test("a clock time is the phone's local time, and a bad value is blank", () => {
  // No offset on purpose: the assertion must not depend on the test machine.
  assert.match(clock("2026-12-01T07:23:00"), /^0?7:23/);
  assert.equal(clock(null), "");
  assert.equal(clock("not a date"), "");
});

test("a map link carries the coordinate that was actually used", () => {
  const href = mapLink(-33.9, 151.2);
  assert.ok(href?.includes("query=-33.900000,151.200000"));
  // A missing or impossible coordinate renders nothing rather than the ocean.
  assert.equal(mapLink(null, 151.2), null);
  assert.equal(mapLink(-33.9, undefined), null);
  assert.equal(mapLink(91, 151.2), null);
  assert.equal(mapLink(-33.9, Number.NaN), null);
});
