// Run: node --test src/lib/approvals.test.ts   (Node 22+, no dependencies)
import { test } from "node:test";
import assert from "node:assert/strict";
import { isAction, outcome, range, summarise, when, type Action } from "./approvals.ts";

const act = (action_type: string, payload: Record<string, unknown>, status = "awaiting_approval", extra: Partial<Action> = {}): Action => ({
  id: "a1", action_type, payload, status, tier: "approve", error: null,
  created_at: "2026-11-30T05:00:00Z", approved_at: null, executed_at: null, ...extra,
});

test("a calendar card shows the real values, not a verb", () => {
  const s = summarise(act("calendar_create", { summary: "Dentist", start: "2026-12-01T15:30:00+11:00", end: "2026-12-01T16:15:00+11:00", location: "Chatswood" }), "en-AU");
  assert.equal(s.title, "Dentist");
  assert.equal(s.rows.find((r) => r.label === "Where")?.value, "Chatswood");
  const whenText = s.rows.find((r) => r.label === "When")!.value;
  assert.match(whenText, / to \d{1,2}:\d{2}/);
  assert.equal((whenText.match(/Dec/g) ?? []).length, 1, whenText);
});

test("a same-day event does not repeat the date; a multi-day one keeps both", () => {
  const one = range("2026-12-01T15:30:00+11:00", "2026-12-01T16:15:00+11:00", "en-AU");
  assert.equal((one.match(/Dec/g) ?? []).length, 1, one);
  assert.match(one, / to \d{1,2}:\d{2}/);
  const two = range("2026-12-01T15:30:00+11:00", "2026-12-03T10:00:00+11:00", "en-AU");
  assert.equal((two.match(/Dec/g) ?? []).length, 2, two);
  assert.equal(range("2026-12-01T15:30:00+11:00", undefined, "en-AU"), when("2026-12-01T15:30:00+11:00", "en-AU"));
  assert.equal(range("not a date", "also not"), "not a date");
});

test("a bad date is shown as given, never 'Invalid Date'", () => {
  assert.equal(when("next tuesday-ish"), "next tuesday-ish");
  assert.equal(when(undefined), "");
  assert.doesNotMatch(summarise(act("schedule_reminder", { message: "Call the bank", remind_at_iso: "soon" })).rows[0].value, /Invalid/);
});

test("an email draft keeps the body out of the card until asked", () => {
  const s = summarise(act("gmail_draft", { to: "sam@example.com", subject: "Dinner", body: "x".repeat(900) }));
  assert.equal(s.rows[0].value, "sam@example.com");
  assert.equal(s.detail?.length, 900);
});

test("a rule card shows the exact rule text", () => {
  const s = summarise(act("brain_learn", { directive: "Keep your replies short.", scope: "general" }));
  assert.equal(s.title, "Keep your replies short.");
  assert.equal(s.kicker, "Remember a rule");
});

test("an interview group lists what it will save, without an empty line", () => {
  const s = summarise(act("interview_group", { title: "Goals", facts: [{ section: "Goals", content: "Goals: ship Sunday" }], rules: [{ directive: "Do not message me at night." }, {}] }));
  assert.equal(s.rows[0].value, "1");
  assert.equal(s.rows[1].value, "2");
  assert.equal(s.detail?.split("\n").length, 2);
});

test("an unknown type still shows its values instead of hiding the request", () => {
  const s = summarise(act("file_write", { path: "/tmp/x", content: "hi", nested: { no: 1 } }));
  assert.deepEqual(s.rows.map((r) => r.label), ["path", "content"]);
});

test("rows are capped at four and long values are clipped", () => {
  const s = summarise(act("whatever", { a: 1, b: 2, c: 3, d: 4, e: 5, f: "y".repeat(500) }));
  assert.equal(s.rows.length, 4);
  assert.ok(summarise(act("update_profile", { section: "S", content: "z".repeat(400) })).title.length >= 400, "titles are not clipped, they are the point");
  assert.ok(summarise(act("save_place", { label: "Home", address: "q".repeat(500) })).rows[0].value.length <= 140);
});

test("outcome: waiting has none; the rest collapse to one honest line", () => {
  assert.equal(outcome(act("brain_learn", { directive: "A rule." })), null);
  assert.equal(outcome(act("brain_learn", { directive: "A rule." }, "executed"))?.tone, "ok");
  assert.equal(outcome(act("brain_learn", { directive: "A rule." }, "denied"))?.text, "Denied: A rule.");
  assert.equal(outcome(act("brain_learn", { directive: "A rule." }, "processing"))?.tone, "busy");
  const failed = outcome(act("calendar_create", { summary: "X" }, "failed", { error: { error: "token expired" } }))!;
  assert.equal(failed.tone, "bad");
  assert.match(failed.text, /token expired/);
});

test("isAction rejects rows that are not actions", () => {
  assert.equal(isAction(null), false);
  assert.equal(isAction({ id: "x" }), false);
  assert.equal(isAction(act("x", {})), true);
});
