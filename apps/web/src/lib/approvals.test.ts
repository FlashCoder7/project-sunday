// Run: node --test src/lib/approvals.test.ts   (Node 22+, no dependencies)
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  day,
  firstLines,
  isAction,
  outcome,
  people,
  range,
  span,
  summarise,
  when,
  type Action,
} from "./approvals.ts";

const act = (action_type: string, payload: Record<string, unknown>, status = "awaiting_approval", extra: Partial<Action> = {}): Action => ({
  id: "a1", action_type, payload, status, tier: "approve", error: null,
  created_at: "2026-11-30T05:00:00Z", approved_at: null, executed_at: null, ...extra,
});

/* ── Calendar ─────────────────────────────────────────────── */

test("a calendar card is a day, a time, a place and how many people — not a verb", () => {
  const s = summarise(
    act("calendar_create", {
      summary: "Dentist",
      // Local (no offset) so the assertions do not depend on the test machine's zone.
      start: "2026-12-01T15:30:00",
      end: "2026-12-01T16:15:00",
      location: "12 High Street",
      attendees: ["a@example.com", "b@example.com", "c@example.com"],
    }),
    "en-AU",
  );
  assert.equal(s.kicker, "Calendar");
  assert.equal(s.title, "Dentist");
  assert.match(s.rows.find((r) => r.label === "Day")!.value, /Tue/);
  assert.match(s.rows.find((r) => r.label === "Day")!.value, /1 Dec/);
  assert.match(s.rows.find((r) => r.label === "Time")!.value, /\d{1,2}:\d{2} – \d{1,2}:\d{2}/);
  assert.equal(s.rows.find((r) => r.label === "Where")!.value, "12 High Street");
  assert.equal(s.rows.find((r) => r.label === "With")!.value, "3 people");
});

test("an all-day event says so, and a date-only due date is a day not UTC midnight", () => {
  assert.equal(span("2026-12-01", "2026-12-02", "en-AU"), "All day");
  assert.equal(span("2026-12-01T09:00:00", undefined, "en-AU"), "09:00");
  assert.match(day("2026-12-01", "en-AU"), /1 Dec/);
  assert.equal(day(undefined, "en-AU"), "");
});

test("calendar_update without a title still reads as a change, with only the rows it has", () => {
  const s = summarise(act("calendar_update", { event_id: "evt_123", start: "2026-12-02T10:00:00+11:00", end: "2026-12-02T11:00:00+11:00" }), "en-AU");
  assert.equal(s.title, "Calendar change");
  assert.deepEqual(s.rows.map((r) => r.label), ["Day", "Time"]);
  assert.ok(!JSON.stringify(s).includes("evt_123"), "an internal id is not what the owner approves");
});

test("one attendee is a person, none is no row", () => {
  assert.equal(people(["a@example.com"]), "1 person");
  assert.equal(people([]), "");
  assert.equal(people(undefined), "");
  const s = summarise(act("calendar_create", { summary: "Call", start: "2026-12-01T09:00:00+11:00", attendees: ["a@example.com"] }));
  assert.equal(s.rows.find((r) => r.label === "With")?.value, "1 person");
});

/* ── Email ────────────────────────────────────────────────── */

test("an email draft shows to, subject and the first three lines; the body waits", () => {
  const body = "Hi Sam,\n\nHere are the details for Friday.\n\nBring the keys.\n\nThanks,\nAlex";
  const s = summarise(act("gmail_draft", { to: "sam@example.com", subject: "Friday", body }));
  assert.equal(s.kicker, "Email draft");
  assert.equal(s.title, "Friday");
  assert.equal(s.rows[0].label, "To");
  assert.equal(s.rows[0].value, "sam@example.com");
  assert.equal(s.preview, "Hi Sam,\nHere are the details for Friday.\nBring the keys.");
  assert.equal(s.preview!.split("\n").length, 3);
  assert.equal(s.detail, body, "the full draft is still available");
  assert.equal(s.detailLabel, "Show full draft");
});

test("firstLines drops blank lines and clips a long line", () => {
  assert.equal(firstLines(" a \n\n\n b \n c \n d "), "a\nb\nc");
  assert.ok(firstLines("x".repeat(500)).endsWith("…"));
});

/* ── Tasks ────────────────────────────────────────────────── */

test("a new task shows its title as the card title with due date and notes rows", () => {
  const s = summarise(act("task_create", {
    title: "Send the form",
    due_date: "2026-12-03",
    description: "Attach the signed copy",
    category: "personal",
    priority: "high",
  }), "en-AU");
  assert.equal(s.kicker, "Task");
  assert.equal(s.title, "Send the form");
  assert.deepEqual(s.rows.map((r) => r.label), ["Due", "Notes"]);
  assert.match(s.rows.find((r) => r.label === "Due")!.value, /3 Dec/);
  assert.equal(s.rows.find((r) => r.label === "Notes")!.value, "Attach the signed copy");
  assert.ok(!JSON.stringify(s).includes("category"), "payload extras are not promoted onto the card");
});

test("a new task without a due date or notes still reads as a task", () => {
  const s = summarise(act("task_create", { title: "Call the dentist" }), "en-AU");
  assert.equal(s.kicker, "Task");
  assert.equal(s.title, "Call the dentist");
  assert.deepEqual(s.rows, []);
  assert.equal(summarise(act("task_create", {})).title, "New task");
});

test("a task note keeps short line breaks and shows long notes in full behind the disclosure", () => {
  const short = "Bring the signed form.\nAsk for Dr Lee.";
  const shortCard = summarise(act("task_create", { title: "Visit", description: short }));
  assert.equal(shortCard.rows.find((r) => r.label === "Notes")!.value, short);
  assert.equal(shortCard.detail, undefined);

  const long = ("First line of a longer note.\nSecond line with the detail.\n" + "More text ".repeat(20)).trim();
  const longCard = summarise(act("task_create", { title: "Send the form", description: long }));
  const row = longCard.rows.find((r) => r.label === "Notes")!;
  assert.ok(row.value.endsWith("…"), "the row is shortened for the card");
  assert.match(row.value, /^First line/);
  assert.equal(longCard.detail, long, "the full queued note is not hidden");
  assert.equal(longCard.detailLabel, "Show full notes");
});

test("a task change lists only the fields that change", () => {
  const s = summarise(act("task_update", { task_id: "t-1", status: "done" }));
  assert.equal(s.kicker, "Task");
  assert.equal(s.title, "Task change");
  assert.deepEqual(s.rows, [{ label: "Status", value: "done" }]);
  assert.ok(!JSON.stringify(s).includes("t-1"));
});

/* ── Reminders ────────────────────────────────────────────── */

test("a reminder is its text and its time", () => {
  const s = summarise(act("schedule_reminder", { message: "Call the bank", remind_at_iso: "2026-12-01T15:30:00" }), "en-AU");
  assert.equal(s.kicker, "Reminder");
  assert.equal(s.title, "Call the bank");
  assert.equal(s.rows.length, 1);
  assert.equal(s.rows[0].label, "When");
  assert.match(s.rows[0].value, /15:30/);
});

/* ── The rest ─────────────────────────────────────────────── */

test("a same-day range does not repeat the date; a multi-day one keeps both", () => {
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
  assert.equal(day("some day"), "some day");
  assert.equal(span("soon"), "soon");
  assert.doesNotMatch(summarise(act("schedule_reminder", { message: "Call the bank", remind_at_iso: "soon" })).rows[0].value, /Invalid/);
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
