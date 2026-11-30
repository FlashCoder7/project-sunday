// Run: node --test src/app/chat/palette.test.ts   (Node 22+)
import { test } from "node:test";
import assert from "node:assert/strict";
import { matchScore, rank, step } from "./palette.ts";

const NAMES = ["New thread", "Open Board", "Chat", "Job hunt", "board notes"];

test("an empty query matches everything, without reordering", () => {
  assert.deepEqual(rank(NAMES, (n) => n, ""), NAMES);
});

test("a word start beats a match inside a word", () => {
  const ranked = rank(["Hunting log", "Job hunt"], (n) => n, "hunt");
  assert.deepEqual(ranked, ["Hunting log", "Job hunt"]);
});

test("a label that starts with the query beats one that only contains it", () => {
  // prefix 3, word start 2, inside a word 1
  const ranked = rank(["Recap chat", "Chat history", "Chat"], (n) => n, "chat");
  assert.deepEqual(ranked, ["Chat", "Chat history", "Recap chat"]);
});

test("matching is case-insensitive and trims the query", () => {
  assert.equal(matchScore("Job hunt", "  JOB "), 3);
});

test("no match is dropped", () => {
  assert.deepEqual(rank(NAMES, (n) => n, "zzz"), []);
  assert.equal(matchScore("Open Board", "zzz"), -1);
});

test("scattered letters are not a fuzzy match", () => {
  assert.equal(matchScore("Open Board", "obrd"), -1);
});

test("arrow navigation wraps at both ends", () => {
  assert.equal(step(0, 3, 1), 1);
  assert.equal(step(2, 3, 1), 0);
  assert.equal(step(0, 3, -1), 2);
  assert.equal(step(1, 0, 1), 0);
});
