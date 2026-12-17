/* Task progress and the "Needs attention" grouping. Pure: the Tasks page
   renders from these rules, and the tests pin the boundary (7 days). */

import { isOverdue, type Task } from "./tasks.ts";

export const PROGRESS_STEPS = [0, 25, 50, 75, 100] as const;
export const STALE_DAYS = 7;
const STALE_MS = STALE_DAYS * 24 * 60 * 60 * 1000;

/** A task's progress as a whole number from 0 to 100. Missing or bad data is 0. */
export function taskProgress(task: Pick<Task, "progress_pct">): number {
  const raw = task.progress_pct;
  if (typeof raw !== "number" || !Number.isFinite(raw)) return 0;
  return Math.max(0, Math.min(100, Math.round(raw)));
}

/** The nearest offered step, so an arbitrary stored value still has a selected chip. */
export function nearestProgressStep(pct: number): (typeof PROGRESS_STEPS)[number] {
  const clamped = Math.max(0, Math.min(100, Math.round(pct)));
  let best: (typeof PROGRESS_STEPS)[number] = PROGRESS_STEPS[0];
  for (const step of PROGRESS_STEPS) {
    if (Math.abs(step - clamped) < Math.abs(best - clamped)) best = step;
  }
  return best;
}

/** The latest time the task was touched: review, update, or creation. */
export function lastTouchedAt(task: Task): Date | null {
  let latest: Date | null = null;
  for (const raw of [task.last_reviewed_at, task.updated_at, task.created_at]) {
    if (!raw) continue;
    const at = new Date(raw);
    if (Number.isNaN(at.getTime())) continue;
    if (!latest || at.getTime() > latest.getTime()) latest = at;
  }
  return latest;
}

/** Overdue, or still open and untouched for at least seven days. */
export function needsAttention(task: Task, now: Date): boolean {
  if (isOverdue(task, now)) return true;
  if (task.status !== "open") return false;
  const touched = lastTouchedAt(task);
  if (!touched) return false;
  return now.getTime() - touched.getTime() >= STALE_MS;
}

export type TaskGroups = {
  attention: Task[];
  rest: Task[];
};

/** Split tasks into the attention group and the rest, keeping input order. */
export function groupTasksByAttention(tasks: readonly Task[], now: Date): TaskGroups {
  const attention: Task[] = [];
  const rest: Task[] = [];
  for (const task of tasks) {
    if (needsAttention(task, now)) attention.push(task);
    else rest.push(task);
  }
  return { attention, rest };
}
