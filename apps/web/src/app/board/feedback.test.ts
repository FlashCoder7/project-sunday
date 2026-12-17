// Run: node --test src/app/board/feedback.test.ts   (Node 22+)
import { test } from "node:test";
import assert from "node:assert/strict";
import { toggleVote, voteOf, votesFromRows, withVote } from "./feedback.ts";

test("a first tap sets a vote and does not mutate the input", () => {
  const before = {};
  assert.deepEqual(toggleVote(before, "item-1", 1), { "item-1": 1 });
  assert.deepEqual(before, {});
});

test("tapping the other thumb switches the vote", () => {
  assert.deepEqual(toggleVote({ "item-1": 1 }, "item-1", -1), { "item-1": -1 });
  assert.deepEqual(toggleVote({ "item-1": -1 }, "item-1", 1), { "item-1": 1 });
});

test("tapping the same thumb again clears the vote", () => {
  assert.deepEqual(toggleVote({ "item-1": 1 }, "item-1", 1), {});
  assert.deepEqual(toggleVote({ "item-1": -1 }, "item-1", -1), {});
});

test("other items keep their votes", () => {
  assert.deepEqual(toggleVote({ a: 1, b: -1 }, "a", 1), { b: -1 });
  assert.deepEqual(toggleVote({ a: 1, b: -1 }, "c", -1), { a: 1, b: -1, c: -1 });
});

test("withVote can restore an old vote and clear a missing one", () => {
  assert.deepEqual(withVote({ a: 1, b: -1 }, "a", -1), { a: -1, b: -1 });
  assert.deepEqual(withVote({ a: 1 }, "a", null), {});
  assert.deepEqual(withVote({}, "missing", null), {});
});

test("voteOf reads a missing map or item as no vote", () => {
  assert.equal(voteOf({ a: 1 }, "a"), 1);
  assert.equal(voteOf({ a: 1 }, "b"), null);
  assert.equal(voteOf(undefined, "a"), null);
});

test("rows convert to a map and bad rows are ignored", () => {
  assert.deepEqual(
    votesFromRows([
      { item_id: "a", vote: 1 },
      { item_id: "b", vote: -1 },
      { item_id: "c", vote: 0 },
      { item_id: "d", vote: 2 },
      { item_id: "e", vote: "1" },
      { vote: 1 },
      null,
      "junk",
    ]),
    { a: 1, b: -1 },
  );
  assert.deepEqual(votesFromRows(null), {});
  assert.deepEqual(votesFromRows(undefined), {});
  assert.deepEqual(votesFromRows({ item_id: "a", vote: 1 }), {});
});
