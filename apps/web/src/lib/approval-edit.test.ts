import test from "node:test";
import assert from "node:assert/strict";
import { applyPatch } from "./approval-edit.ts";

const ev = { summary: "Dentist", start: "2026-12-18T15:00:00", end: "2026-12-18T16:00:00", location: "Rosebery" };

test("changes only the named fields", () => {
  const r = applyPatch("calendar_create", ev, { start: "2026-12-18T16:00:00", end: "2026-12-18T17:00:00" });
  assert.ok(r.ok);
  if (r.ok) { assert.equal(r.payload.start, "2026-12-18T16:00:00"); assert.equal(r.payload.summary, "Dentist"); assert.deepEqual(r.changed, ["start", "end"]); }
});
test("refuses ids, unknown fields and other tools", () => {
  assert.equal(applyPatch("calendar_update", { event_id: "a" }, { event_id: "b" }).ok, false);
  assert.equal(applyPatch("calendar_create", ev, { attendees: "x" }).ok, false);
  assert.equal(applyPatch("file_write", {}, { path: "x" }).ok, false);
});
test("validates times and types", () => {
  assert.equal(applyPatch("calendar_create", ev, { start: "tomorrow 4pm" }).ok, false);
  assert.equal(applyPatch("calendar_create", ev, { summary: 5 }).ok, false);
  assert.equal(applyPatch("calendar_create", ev, { summary: "Dentist" }).ok, false); // no change
});
test("email draft is editable", () => {
  const r = applyPatch("gmail_draft", { to: "a@b.c", subject: "Hi", body: "x" }, { subject: "Running late" });
  assert.ok(r.ok);
});
test("a new task is editable before it is saved (PS-90)", () => {
  const r = applyPatch("task_create", { title: "Call dentist", priority: "normal" }, { title: "Call the dentist", due_date: "2026-12-20" });
  assert.ok(r.ok && r.payload.title === "Call the dentist" && r.payload.due_date === "2026-12-20");
  assert.equal(applyPatch("task_create", { title: "x" }, { due_date: "next friday" }).ok, false);
  assert.equal(applyPatch("task_create", { title: "x" }, { priority: "high" }).ok, false);
});
