import test from "node:test";
import assert from "node:assert/strict";
import { buildEditPatch, editFields, initialEditValues } from "./approval-form.ts";

test("offers only the editable fields for an action type", () => {
  assert.deepEqual(
    editFields("calendar_create").map((f) => f.key),
    ["summary", "start", "end", "location", "description"],
  );
  assert.deepEqual(
    editFields("gmail_draft").map((f) => f.key),
    ["to", "subject", "body"],
  );
  assert.equal(editFields("file_write").length, 0);
  assert.equal(editFields("calendar_create").find((f) => f.key === "description")?.multiline, true);
  assert.equal(editFields("calendar_create").find((f) => f.key === "summary")?.label, "Title");
  assert.deepEqual(
    editFields("task_create").map((f) => [f.key, f.label]),
    [["title", "Title"], ["due_date", "Due date (YYYY-MM-DD)"], ["description", "Notes"]],
  );
});

test("starts with the queued payload values as strings", () => {
  const values = initialEditValues("calendar_create", {
    summary: "Dentist",
    start: "2026-12-18T15:00:00",
    location: null,
    attendees: ["a@b.c"],
  });
  assert.deepEqual(values, {
    summary: "Dentist",
    start: "2026-12-18T15:00:00",
    end: "",
    location: "",
    description: "",
  });
});

test("builds a patch with only changed editable fields, trimmed", () => {
  const payload = { summary: "Dentist", start: "2026-12-18T15:00:00", location: "Rosebery" };
  const r = buildEditPatch("calendar_create", payload, {
    summary: "  Dentist  ",
    start: "2026-12-18T16:00:00",
    end: "2026-12-18T17:00:00",
    location: "Rosebery",
    description: "",
    event_id: "not-allowed",
  });
  assert.deepEqual(r, {
    ok: true,
    patch: { start: "2026-12-18T16:00:00", end: "2026-12-18T17:00:00" },
  });
});

test("refuses an empty change and non-editable actions", () => {
  assert.deepEqual(
    buildEditPatch("gmail_draft", { to: "a@b.c", subject: "Hi", body: "x" }, { to: "a@b.c", subject: "Hi", body: "x" }),
    { ok: false, error: "Nothing changed." },
  );
  assert.deepEqual(
    buildEditPatch("file_write", {}, { path: "x" }),
    { ok: false, error: "This kind of action cannot be edited." },
  );
});
