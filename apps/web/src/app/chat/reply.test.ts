// Run: node --test src/app/chat/reply.test.ts   (Node 22+, no dependencies)
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  FAILED_REPLY_TEXT,
  SLOW_REPLY_MS,
  SLOW_REPLY_TEXT,
  TRACES_HREF,
  hasLoopBreak,
  showFailedReply,
  showSlowReply,
} from "./reply.ts";

test("the slow line waits 20 seconds and only shows while pending", () => {
  assert.equal(SLOW_REPLY_MS, 20_000);
  assert.equal(showSlowReply(true, false), false);
  assert.equal(showSlowReply(true, true), true);
  assert.equal(showSlowReply(false, true), false);
  assert.equal(SLOW_REPLY_TEXT, "Still working, this is taking longer than usual");
});

test("the failed line shows under a reply only when the turn hit a loop_break", () => {
  assert.equal(showFailedReply(true, true), true);
  assert.equal(showFailedReply(true, false), false);
  assert.equal(showFailedReply(false, true), false);
  assert.equal(FAILED_REPLY_TEXT, "I hit a problem on the way; details are in Traces");
  assert.equal(TRACES_HREF, "/traces");
});

test("loop_break rows are detected and ordinary rows are not", () => {
  assert.equal(hasLoopBreak([{ type: "thought" }, { type: "tool_call" }, { type: "final" }]), false);
  assert.equal(hasLoopBreak([{ type: "thought" }, { type: "loop_break" }]), true);
  assert.equal(hasLoopBreak([]), false);
  assert.equal(hasLoopBreak([{ type: "loop_break", error: "write-tier-halt" }]), false);
  assert.equal(hasLoopBreak([{ type: "loop_break", error: "cap-hit" }]), true);
});

test("every row type other than loop_break is ignored", () => {
  for (const type of ["thought", "tool_call", "tool_result", "final"]) {
    assert.equal(hasLoopBreak([{ type }]), false, type);
  }
});
