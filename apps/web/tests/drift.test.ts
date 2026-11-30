// PS-11's six fixtures: a continuing message, a new topic, a short message, no
// context, a repeated-word message, and one that only shares a generic word.
//
//   node --experimental-strip-types --test tests/drift.test.ts
//
// (Node 22 strips the types; there is no test framework in apps/web and this
// ticket did not add a dependency.)

import assert from "node:assert/strict";
import test from "node:test";

import { contentWords, topicDrift } from "../src/app/chat/drift.ts";

const TAX = [
  "Oman tax and residency for expats: the 5% corporate tax rate, who pays it, and when the residency visa renews.",
  "What is the corporate tax rate in Oman for a small company?",
  "Does the residency visa depend on the company staying registered?",
  "And how does Muscat handle the filing deadline?",
];

test("continuing the same subject is not drift", () => {
  const result = topicDrift(
    "What about the Oman corporate tax rate for a company registered in Muscat next year?",
    TAX,
  );
  assert.equal(result.drifting, false);
  assert.ok(result.overlap >= 0.2, `overlap ${result.overlap}`);
});

test("an unrelated subject is drift", () => {
  const result = topicDrift(
    "Which lithium iron phosphate chemistry should the battery prototype use next quarter?",
    TAX,
  );
  assert.equal(result.drifting, true);
  assert.equal(result.shared.length, 0, result.shared.join(","));
});

test("a message too short to judge is not drift", () => {
  const result = topicDrift("and the rate?", TAX);
  assert.equal(result.drifting, false);
  assert.ok(result.words < 4, `words ${result.words}`);
});

test("a thread with no context yet cannot drift", () => {
  const result = topicDrift(
    "Which lithium iron phosphate chemistry should the battery prototype use?",
    [],
  );
  assert.equal(result.drifting, false);
  assert.equal(result.overlap, 0);
});

test("a message that only repeats itself is not judged", () => {
  const result = topicDrift("tax tax tax tax tax", TAX);
  assert.equal(result.drifting, false);
  assert.equal(result.words, 1);
});

test("a message whose only overlap is stop words is drift", () => {
  // Six content words, none of them from the tax thread: the words the two
  // messages have in common ("can", "the", "for", "and") are stop words.
  const result = topicDrift(
    "Can you remind me where to look for the office stationery order form?",
    TAX,
  );
  assert.equal(result.drifting, true);
  assert.ok(result.words >= 4, `words ${result.words}`);
  assert.equal(result.shared.length, 0, result.shared.join(","));
});

test("stop words and possessives are handled", () => {
  assert.deepEqual(contentWords("The company's TAX rate, and the visa"), [
    "company",
    "tax",
    "rate",
    "visa",
  ]);
});
