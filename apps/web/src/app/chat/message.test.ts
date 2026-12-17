// Run: node --test src/app/chat/message.test.ts   (Node 22+)
import { test } from "node:test";
import assert from "node:assert/strict";
import { TASK_TITLE_MAX, taskTitleFrom } from "./message.ts";

test("newlines and repeated spaces become one line", () => {
  assert.equal(taskTitleFrom("  Call the\n\ndentist  about\tFriday "), "Call the dentist about Friday");
});

test("short messages are kept whole", () => {
  assert.equal(taskTitleFrom("Buy groceries"), "Buy groceries");
});

test("long messages are cut with an ellipsis and never exceed the cap", () => {
  const title = taskTitleFrom("x".repeat(300));
  assert.equal(title.length, TASK_TITLE_MAX);
  assert.ok(title.endsWith("…"));
  assert.equal(title, "x".repeat(TASK_TITLE_MAX - 1) + "…");
});

test("a cut never leaves a trailing space before the ellipsis", () => {
  const title = taskTitleFrom("a".repeat(TASK_TITLE_MAX - 2) + " bbbbb");
  assert.ok(title.length <= TASK_TITLE_MAX, `${title.length} chars`);
  assert.equal(title, "a".repeat(TASK_TITLE_MAX - 2) + "…");
  assert.ok(!title.includes(" …"));
});

test("an empty message still makes a title", () => {
  assert.equal(taskTitleFrom("   \n "), "Task from chat");
});
