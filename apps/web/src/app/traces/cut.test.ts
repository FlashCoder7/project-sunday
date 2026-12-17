// Run: node --test src/app/traces/cut.test.ts   (Node 22+, no dependencies)
import { test } from "node:test";
import assert from "node:assert/strict";
import { ERROR_CLAMP, cutText } from "./cut.ts";

test("short error text is left alone", () => {
  const short = "TimeoutError: the trip planner did not answer in time";
  assert.deepEqual(cutText(short), { text: short, clipped: false, length: short.length });
});

test("text at exactly the limit is not clipped", () => {
  const exact = "x".repeat(ERROR_CLAMP);
  const cut = cutText(exact);
  assert.equal(cut.clipped, false);
  assert.equal(cut.text, exact);
  assert.equal(cut.length, ERROR_CLAMP);
});

test("long text keeps the first 300 characters and the full length", () => {
  const long = "a".repeat(ERROR_CLAMP) + "tail that should be hidden";
  const cut = cutText(long);
  assert.equal(cut.clipped, true);
  assert.equal(cut.text, `${"a".repeat(ERROR_CLAMP)}…`);
  assert.equal(cut.length, long.length);
});

test("newlines and markup stay plain text inside the cut", () => {
  const raw = `line one\n<b>not html</b>\n${"z".repeat(ERROR_CLAMP)}`;
  const cut = cutText(raw);
  assert.equal(cut.clipped, true);
  assert.ok(cut.text.startsWith("line one\n<b>not html</b>\n"));
  assert.ok(cut.text.endsWith("…"));
  assert.equal(cut.length, raw.length);
});

test("a custom limit works and an empty string is handled", () => {
  assert.equal(cutText("abcdef", 3).text, "abc…");
  assert.equal(cutText("abcdef", 3).clipped, true);
  assert.deepEqual(cutText(""), { text: "", clipped: false, length: 0 });
});
