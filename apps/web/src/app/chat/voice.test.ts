// Run: node --test src/app/chat/voice.test.ts   (Node 22+, no dependencies)
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  addDictation,
  dictationText,
  foldResults,
  voiceErrorMessage,
  type SpeechResultListLike,
} from "./voice.ts";

const results = (...rows: Array<{ text: string; final?: boolean }>): SpeechResultListLike => {
  const list: SpeechResultListLike = { length: rows.length };
  rows.forEach((row, i) => {
    list[i] = { isFinal: row.final ?? false, 0: { transcript: row.text } };
  });
  return list;
};

test("dictation adds to what is already typed, with one space", () => {
  assert.equal(addDictation("", "remind me"), "remind me");
  assert.equal(addDictation("Today:", "call the bank"), "Today: call the bank");
  assert.equal(addDictation("Today: ", "call the bank"), "Today: call the bank");
  assert.equal(addDictation("Line one\n", "line two"), "Line one\nline two");
});

test("an empty transcript leaves the composer untouched", () => {
  assert.equal(addDictation("draft text", "   "), "draft text");
  assert.equal(dictationText("draft", "", ""), "draft");
});

test("interim words show live and are replaced by the final text", () => {
  const first = foldResults({ final: "", interim: "" }, results({ text: "call the" }), 0);
  assert.deepEqual(first, { final: "", interim: "call the" });
  assert.equal(dictationText("", first.final, first.interim), "call the");

  const second = foldResults(first, results({ text: "call the bank", final: true }), 0);
  assert.deepEqual(second, { final: "call the bank", interim: "" });
  assert.equal(dictationText("", second.final, second.interim), "call the bank");
});

test("final results commit once and later results append", () => {
  const first = foldResults({ final: "", interim: "" }, results({ text: "call the bank", final: true }), 0);
  const second = foldResults(
    first,
    results({ text: "call the bank", final: true }, { text: "tomorrow" }),
    1
  );
  assert.deepEqual(second, { final: "call the bank", interim: "tomorrow" });
  assert.equal(dictationText("", second.final, second.interim), "call the bank tomorrow");
});

test("interim text stays after the committed words, preserving the draft", () => {
  const session = foldResults(
    { final: "Email Sam", interim: "" },
    results({ text: "about", final: true }, { text: "Friday" }),
    0
  );
  assert.equal(dictationText("Draft:", session.final, session.interim), "Draft: Email Sam about Friday");
});

test("whitespace inside speech is collapsed", () => {
  assert.equal(addDictation("", "  hello   there \n"), "hello there");
});

test("errors become plain sentences, and a manual stop is silent", () => {
  assert.equal(voiceErrorMessage("aborted"), null);
  assert.match(voiceErrorMessage("not-allowed") ?? "", /Microphone access is blocked/);
  assert.match(voiceErrorMessage("service-not-allowed") ?? "", /Microphone access is blocked/);
  assert.match(voiceErrorMessage("no-speech") ?? "", /No speech/);
  assert.match(voiceErrorMessage("audio-capture") ?? "", /No microphone/);
  assert.match(voiceErrorMessage("network") ?? "", /network/);
  assert.match(voiceErrorMessage("language-not-supported") ?? "", /language/);
  assert.match(voiceErrorMessage("something-else") ?? "", /Try again|try again/);
});
