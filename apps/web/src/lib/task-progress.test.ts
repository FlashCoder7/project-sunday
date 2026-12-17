import test from "node:test";
import assert from "node:assert/strict";
import {
  groupTasksByAttention,
  lastTouchedAt,
  nearestProgressStep,
  needsAttention,
  taskProgress,
  STALE_DAYS,
} from "./task-progress.ts";
import type { Task } from "./tasks.ts";

const NOW = new Date(2026, 11, 17, 12, 0, 0);
const daysAgo = (days: number) => new Date(NOW.getTime() - days * 86_400_000).toISOString();

function task(overrides: Partial<Task> & { id: string }): Task {
  return {
    title: "Task",
    status: "open",
    priority: 2,
    due_date: null,
    category: null,
    is_archived: false,
    created_at: daysAgo(30),
    ...overrides,
  };
}

test("an overdue task needs attention even when recently touched", () => {
  const t = task({ id: "late", due_date: "2026-12-16", updated_at: daysAgo(0) });
  assert.equal(needsAttention(t, NOW), true);
});

test("an open task untouched for seven days needs attention", () => {
  const stale = task({ id: "stale", updated_at: daysAgo(STALE_DAYS) });
  const fresh = task({ id: "fresh", updated_at: daysAgo(STALE_DAYS - 1) });
  assert.equal(needsAttention(stale, NOW), true);
  assert.equal(needsAttention(fresh, NOW), false);
});

test("a recent review counts as touching the task", () => {
  const t = task({
    id: "reviewed",
    updated_at: daysAgo(20),
    last_reviewed_at: daysAgo(2),
  });
  assert.equal(needsAttention(t, NOW), false);
  assert.equal(lastTouchedAt(t)?.toISOString(), daysAgo(2));
});

test("only open tasks go stale; in-progress tasks are not flagged for age", () => {
  const t = task({ id: "doing", status: "in_progress", updated_at: daysAgo(20) });
  assert.equal(needsAttention(t, NOW), false);
});

test("groups attention first and keeps the order inside each group", () => {
  const fresh = task({ id: "fresh", updated_at: daysAgo(1) });
  const late = task({ id: "late", due_date: "2026-12-16", updated_at: daysAgo(0) });
  const stale = task({ id: "stale", updated_at: daysAgo(10) });
  const doing = task({ id: "doing", status: "in_progress", updated_at: daysAgo(10) });
  const groups = groupTasksByAttention([fresh, late, stale, doing], NOW);
  assert.deepEqual(groups.attention.map((t) => t.id), ["late", "stale"]);
  assert.deepEqual(groups.rest.map((t) => t.id), ["fresh", "doing"]);
});

test("progress is clamped to 0..100 and defaults to 0", () => {
  assert.equal(taskProgress({ progress_pct: 50 }), 50);
  assert.equal(taskProgress({ progress_pct: 150 }), 100);
  assert.equal(taskProgress({ progress_pct: -5 }), 0);
  assert.equal(taskProgress({}), 0);
  assert.equal(taskProgress({ progress_pct: Number.NaN }), 0);
});

test("an arbitrary stored progress maps to the nearest offered step", () => {
  assert.equal(nearestProgressStep(0), 0);
  assert.equal(nearestProgressStep(30), 25);
  assert.equal(nearestProgressStep(60), 50);
  assert.equal(nearestProgressStep(90), 100);
  assert.equal(nearestProgressStep(150), 100);
});
