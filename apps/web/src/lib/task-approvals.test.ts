import test from "node:test";
import assert from "node:assert/strict";
import { awaitingApprovalLabel, countAwaitingTaskCreates } from "./task-approvals.ts";

test("counts only task_create actions waiting for approval", () => {
  const rows = [
    { action_type: "task_create", status: "awaiting_approval" },
    { action_type: "task_create", status: "awaiting_approval" },
    { action_type: "task_create", status: "executed" },
    { action_type: "task_update", status: "awaiting_approval" },
    { action_type: "gmail_draft", status: "awaiting_approval" },
    { action_type: "task_create" },
    { status: "awaiting_approval" },
    null,
    "not a row",
    {},
  ];
  assert.equal(countAwaitingTaskCreates(rows), 2);
  assert.equal(countAwaitingTaskCreates([]), 0);
});

test("the note label is singular for one task and plural for more", () => {
  assert.equal(awaitingApprovalLabel(0), null);
  assert.equal(awaitingApprovalLabel(-1), null);
  assert.equal(awaitingApprovalLabel(Number.NaN), null);
  assert.equal(awaitingApprovalLabel(1), "1 task is waiting for your approval");
  assert.equal(awaitingApprovalLabel(3), "3 tasks are waiting for your approval");
  assert.equal(awaitingApprovalLabel(1.9), "1 task is waiting for your approval");
});
