// Run: node --test src/app/schedule/schedule.test.ts   (Node 22+, no dependencies)
import { test } from "node:test";
import assert from "node:assert/strict";
import { dayKey, dueLabel, getMonday, getWeekDates, isAllDay } from "./schedule.ts";

test("a day key is the local date, not the UTC one", () => {
  // 23:30 local is already the next day in UTC for most of the world.
  assert.equal(dayKey(new Date(2026, 11, 1, 23, 30)), "2026-12-01");
  assert.equal(dayKey(new Date(2026, 0, 5)), "2026-01-05");
});

test("the week runs Monday to Sunday", () => {
  // 1 Dec 2026 is a Tuesday.
  const days = getWeekDates(new Date(2026, 11, 1));
  assert.equal(days.length, 7);
  assert.deepEqual(days.map(dayKey), [
    "2026-11-30",
    "2026-12-01",
    "2026-12-02",
    "2026-12-03",
    "2026-12-04",
    "2026-12-05",
    "2026-12-06",
  ]);
});

test("Sunday stays in the week that started on Monday", () => {
  assert.equal(dayKey(getMonday(new Date(2026, 11, 6))), "2026-11-30");
  assert.equal(dayKey(getMonday(new Date(2026, 11, 7))), "2026-12-07");
});

test("week days are at local midnight", () => {
  for (const d of getWeekDates(new Date(2026, 11, 1, 18, 45))) {
    assert.equal(d.getHours(), 0);
    assert.equal(d.getMinutes(), 0);
  }
});

test("an all-day event is midnight UTC, and a timed one is not", () => {
  assert.equal(isAllDay("2026-12-01T00:00:00Z"), true);
  assert.equal(isAllDay("2026-12-01T09:30:00Z"), false);
  // Midnight in a +11 zone is lunchtime UTC: a timed event, not an all-day one.
  assert.equal(isAllDay("2026-12-01T00:00:00+11:00"), false);
});

test("a due label separates today from a day that has passed", () => {
  assert.equal(dueLabel(null, "2026-12-01"), "");
  assert.equal(dueLabel("2026-12-01", "2026-12-01"), "Today");
  assert.ok(dueLabel("2026-11-27", "2026-12-01").startsWith("Late · "));
  assert.ok(!dueLabel("2026-12-03", "2026-12-01").startsWith("Late"));
});
