import test from "node:test";
import assert from "node:assert/strict";
import { THINKING_OPTIONS, withThinkingPrefix } from "./thinking.ts";

test("Auto sends the message unchanged", () => {
  assert.equal(withThinkingPrefix("  what is on today?  ", "auto"), "what is on today?");
});

test("Quick and Deep prepend the worker's command", () => {
  assert.equal(withThinkingPrefix("what is on today?", "quick"), "/quick what is on today?");
  assert.equal(withThinkingPrefix("plan my week", "deep"), "/deep plan my week");
});

test("an empty message stays empty", () => {
  assert.equal(withThinkingPrefix("   ", "quick"), "");
  assert.equal(withThinkingPrefix("", "deep"), "");
});

test("an existing thinking command is not doubled", () => {
  assert.equal(withThinkingPrefix("/quick already fast", "deep"), "/quick already fast");
  assert.equal(withThinkingPrefix("/deep already deep", "quick"), "/deep already deep");
  assert.equal(withThinkingPrefix("/think high carefully", "quick"), "/think high carefully");
  assert.equal(withThinkingPrefix("/quickly check", "quick"), "/quick /quickly check");
});

test("offers Auto, Quick and Deep in that order", () => {
  assert.deepEqual(
    THINKING_OPTIONS.map((o) => [o.value, o.label]),
    [["auto", "Auto"], ["quick", "Quick"], ["deep", "Deep"]],
  );
});
