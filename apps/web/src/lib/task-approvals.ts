/* Awaiting task approvals (PS-94). Pure: the Tasks page reads action_queue
   with the user's session client, then this helper decides whether the
   "Awaiting approval" note is needed and how many tasks it names. */

/** How many task_create actions are still waiting for the owner's OK. */
export function countAwaitingTaskCreates(rows: readonly unknown[]): number {
  let count = 0;
  for (const row of rows) {
    if (!row || typeof row !== "object") continue;
    const o = row as Record<string, unknown>;
    if (o.action_type === "task_create" && o.status === "awaiting_approval") count += 1;
  }
  return count;
}

/** One line under the note heading, or null when there is nothing to show. */
export function awaitingApprovalLabel(count: number): string | null {
  if (!Number.isFinite(count) || count <= 0) return null;
  const n = Math.floor(count);
  return n === 1
    ? "1 task is waiting for your approval"
    : `${n} tasks are waiting for your approval`;
}
