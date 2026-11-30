// Run: node --test src/app/profile/interview.test.ts   (Node 22+)
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  GROUPS,
  TOTAL_QUESTIONS,
  interviewProgress,
  isInterviewState,
  type InterviewState,
} from "./interview.ts";

const state = (status: InterviewState["status"], group_idx: number, q_idx: number): InterviewState => ({
  status,
  group_idx,
  q_idx,
  updated_at: "2026-11-30T00:00:00Z",
});

test("the mirrored script has six groups and 17 questions", () => {
  assert.equal(GROUPS.length, 6);
  assert.equal(TOTAL_QUESTIONS, 17);
});

test("no row at all is not started, with the full count showing", () => {
  const p = interviewProgress(null);
  assert.equal(p.started, false);
  assert.equal(p.finished, false);
  assert.equal(p.answered, 0);
  assert.equal(p.total, 17);
  assert.equal(p.questionNumber, null);
});

test("the first question is number one, in Goals", () => {
  const p = interviewProgress(state("active", 0, 0));
  assert.equal(p.questionNumber, 1);
  assert.equal(p.answered, 0);
  assert.equal(p.groupTitle, "Goals");
  assert.equal(p.percent, 0);
});

test("a question inside a later group counts the groups before it", () => {
  // goals 2 + routines 3 = 5 done, plus q_idx 1 inside work
  const p = interviewProgress(state("active", 2, 1));
  assert.equal(p.answered, 6);
  assert.equal(p.questionNumber, 7);
  assert.equal(p.groupTitle, "Work and projects");
  assert.equal(p.percent, 35);
});

test("paused keeps its place", () => {
  const p = interviewProgress(state("paused", 3, 0));
  assert.equal(p.started, true);
  assert.equal(p.finished, false);
  assert.equal(p.questionNumber, 8);
  assert.equal(p.groupTitle, "People");
});

test("the last question is question 17", () => {
  const p = interviewProgress(state("active", 5, 3));
  assert.equal(p.questionNumber, 17);
  assert.equal(p.percent, 94);
});

test("done and an index past the end both read as finished", () => {
  for (const s of [state("done", 6, 0), state("active", 99, 99)]) {
    const p = interviewProgress(s);
    assert.equal(p.finished, true);
    assert.equal(p.percent, 100);
    assert.equal(p.answered, 17);
    assert.equal(p.questionNumber, null);
  }
});

test("a q_idx past its group clamps instead of inventing a question 18", () => {
  const p = interviewProgress(state("active", 0, 9));
  assert.equal(p.questionNumber, 2);
  assert.equal(p.groupTitle, "Goals");
});

test("only real rows pass the guard", () => {
  assert.equal(isInterviewState(state("active", 0, 0)), true);
  assert.equal(isInterviewState(null), false);
  assert.equal(isInterviewState({ status: "paused" }), false);
  assert.equal(isInterviewState({ status: "nope", group_idx: 0, q_idx: 0 }), false);
});
