// Run: node --test src/app/chat/steps.test.ts   (Node 22+, no dependencies)
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  FAILED_NOTE,
  STOPPED_TEXT,
  THOUGHT_MAX,
  VISIBLE_LINES,
  foldTurns,
  labelForTool,
  oneLine,
  windowLines,
  type StepRow,
} from "./steps.ts";

const row = (over: Partial<StepRow>): StepRow => ({
  id: "r1",
  step_index: 0,
  type: "tool_call",
  tool_name: "web_search",
  result: null,
  error: null,
  created_at: "2026-12-01T00:00:00Z",
  ...over,
});

test("rows are ordered by the loop's step, then by when they were written", () => {
  const lines = foldTurns([
    row({ id: "c2", step_index: 1, tool_name: "calendar_query", created_at: "2026-12-01T00:00:03Z" }),
    row({ id: "c1", step_index: 0, tool_name: "web_search", created_at: "2026-12-01T00:00:01Z" }),
  ]);
  assert.deepEqual(lines.map((l) => l.text), ["Searching the web", "Checking your calendar"]);
});

test("a call and its result share one line, and the result's text never appears", () => {
  const lines = foldTurns([
    row({ id: "call", step_index: 2, type: "tool_call", tool_name: "gmail_search" }),
    row({
      id: "result",
      step_index: 2,
      type: "tool_result",
      tool_name: "gmail_search",
      result: "SECRET TOOL OUTPUT: invoice 4471",
      created_at: "2026-12-01T00:00:02Z",
    }),
  ]);
  assert.equal(lines.length, 1);
  assert.equal(lines[0].text, "Searching your email");
  assert.equal(lines[0].state, "done");
  assert.equal(lines[0].note, null);
  assert.ok(!JSON.stringify(lines).includes("SECRET TOOL OUTPUT"));
});

test("a failed result marks the same line instead of adding a second", () => {
  const lines = foldTurns([
    row({ id: "call", step_index: 0 }),
    row({
      id: "result",
      step_index: 0,
      type: "tool_result",
      error: "TimeoutError: SECRET STACK",
      created_at: "2026-12-01T00:00:01Z",
    }),
  ]);
  assert.equal(lines.length, 1);
  assert.equal(lines[0].state, "failed");
  assert.equal(lines[0].note, FAILED_NOTE);
  assert.ok(!JSON.stringify(lines).includes("SECRET STACK"));
});

test("tool arguments never reach a line", () => {
  const withArgs = {
    ...row({ id: "call", step_index: 0, tool_name: "calendar_create" }),
    args: { summary: "SECRET APPOINTMENT", attendees: ["SECRET PERSON"] },
  } as StepRow;
  const out = foldTurns([withArgs]);
  assert.equal(out[0].text, "Adding a calendar event");
  assert.ok(!JSON.stringify(out).includes("SECRET APPOINTMENT"));
  assert.ok(!JSON.stringify(out).includes("SECRET PERSON"));
});

test("a thought is one trimmed line, cut to 90 characters", () => {
  const long = "I need to check the calendar\n\nand then work out the travel time. " + "x".repeat(120);
  const [line] = foldTurns([
    row({ id: "t", step_index: 0, type: "thought", tool_name: null, result: long }),
  ]);
  assert.equal(line.state, "done");
  assert.ok(!line.text.includes("\n"));
  assert.ok(line.text.length <= THOUGHT_MAX, `${line.text.length} chars`);
  assert.ok(line.text.endsWith("…"));
  assert.equal(oneLine("  a   b  ", 90), "a b");
});

test("a thought and its tool call are separate lines even though they share a step", () => {
  const lines = foldTurns([
    row({ id: "t", step_index: 4, type: "thought", tool_name: null, result: "Checking prices." }),
    row({ id: "c", step_index: 4, type: "tool_call", tool_name: "web_search", created_at: "2026-12-01T00:00:01Z" }),
  ]);
  assert.deepEqual(lines.map((l) => l.text), ["Checking prices.", "Searching the web"]);
});

test("an unknown tool is still a line, with its underscores removed", () => {
  assert.equal(labelForTool("do_magic"), "Do magic");
  assert.equal(labelForTool(null), "Working");
  const [line] = foldTurns([row({ id: "u", step_index: 0, tool_name: "do_magic" })]);
  assert.equal(line.text, "Do magic");
});

test("loop_break says only 'Stopped early' and closes a call left running", () => {
  const lines = foldTurns([
    row({ id: "call", step_index: 1, tool_name: "file_write" }),
    row({ id: "stop", step_index: 1, type: "loop_break", error: "write-tier-halt", created_at: "2026-12-01T00:00:02Z" }),
  ]);
  assert.deepEqual(lines.map((l) => l.text), ["Writing a file", STOPPED_TEXT]);
  assert.equal(lines[0].state, "stopped");
  assert.equal(lines[1].state, "stopped");
  assert.ok(!JSON.stringify(lines).includes("write-tier-halt"));
});

test("final is not a step", () => {
  const lines = foldTurns([
    row({ id: "f", step_index: 3, type: "final", tool_name: null, result: "The answer" }),
  ]);
  assert.deepEqual(lines, []);
});

test("the same row seen twice is folded once", () => {
  const twice = row({ id: "same", step_index: 0 });
  assert.equal(foldTurns([twice, { ...twice }]).length, 1);
});

test("the visible window is the last five lines, oldest first", () => {
  const lines = Array.from({ length: 7 }, (_, i) => ({
    key: `k${i}`,
    text: `line ${i}`,
    state: "done" as const,
    note: null,
  }));
  const shown = windowLines(lines);
  assert.equal(shown.length, VISIBLE_LINES);
  assert.deepEqual(shown.map((l) => l.text), ["line 2", "line 3", "line 4", "line 5", "line 6"]);
});

test("a tool result with no call still gets one line", () => {
  const lines = foldTurns([
    row({ id: "only", step_index: 0, type: "tool_result", tool_name: "nonexistent_tool", error: "unknown tool" }),
  ]);
  assert.equal(lines.length, 1);
  assert.equal(lines[0].text, "Nonexistent tool");
  assert.equal(lines[0].state, "failed");
});
