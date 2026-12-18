// Run: node --test src/lib/export-data.test.ts   (Node 22+)
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  EXPORT_TABLES,
  exportFileName,
  shapeExport,
  type ExportRows,
} from "./export-data.ts";

test("every export table is present in the fixed order, even when empty", () => {
  const out = shapeExport("user-1", {}, "2026-12-18T01:02:03.000Z");
  assert.equal(out.format, "sunday-export");
  assert.equal(out.version, 1);
  assert.equal(out.exported_at, "2026-12-18T01:02:03.000Z");
  assert.equal(out.user_id, "user-1");
  const names = EXPORT_TABLES.map((t) => t.name);
  assert.deepEqual(Object.keys(out.tables), names);
  for (const { name, orderBy } of EXPORT_TABLES) {
    assert.ok(orderBy, `${name} has an order column`);
    assert.deepEqual(out.tables[name], []);
    assert.equal(out.counts[name], 0);
  }
  assert.equal(new Set(names).size, names.length, "each table appears once");
});

test("soft-deleted messages and tasks are kept and marked", () => {
  const rows: Partial<ExportRows> = {
    messages: [
      { id: "m1", content: "kept", is_deleted: false },
      { id: "m2", content: "removed", is_deleted: true },
    ],
    tasks: [
      { id: "t1", title: "active", is_archived: false },
      { id: "t2", title: "archived", is_archived: true },
    ],
    brain_directives: [
      { id: "d1", directive: "active rule", active: true },
      { id: "d2", directive: "retired rule", active: false },
    ],
  };
  const out = shapeExport("user-1", rows, "2026-12-18T00:00:00.000Z");

  assert.deepEqual(out.tables.messages, [
    { id: "m1", content: "kept", is_deleted: false, soft_deleted: false },
    { id: "m2", content: "removed", is_deleted: true, soft_deleted: true },
  ]);
  assert.deepEqual(out.tables.tasks, [
    { id: "t1", title: "active", is_archived: false, soft_deleted: false },
    { id: "t2", title: "archived", is_archived: true, soft_deleted: true },
  ]);
  assert.deepEqual(out.tables.brain_directives, [
    { id: "d1", directive: "active rule", active: true, soft_deleted: false },
    { id: "d2", directive: "retired rule", active: false, soft_deleted: true },
  ]);
  assert.equal(out.counts.messages, 2, "soft-deleted rows count too");
  assert.equal(out.counts.tasks, 2);
  assert.equal(out.counts.brain_directives, 2);
});

test("tables without a soft-delete flag are still marked false and keep their fields", () => {
  const rows: Partial<ExportRows> = {
    notifications: [{ id: "n1", title: "hello", read: false }],
    user_profile: [{ id: "p1", user_id: "user-1", content: "facts" }],
    board_item_feedback: [{ user_id: "user-1", item_id: "i1", vote: 1 }],
  };
  const out = shapeExport("user-1", rows, "2026-12-18T00:00:00.000Z");
  assert.deepEqual(out.tables.notifications, [
    { id: "n1", title: "hello", read: false, soft_deleted: false },
  ]);
  assert.deepEqual(out.tables.user_profile, [
    { id: "p1", user_id: "user-1", content: "facts", soft_deleted: false },
  ]);
  assert.deepEqual(out.tables.board_item_feedback, [
    { user_id: "user-1", item_id: "i1", vote: 1, soft_deleted: false },
  ]);
  assert.deepEqual(out.counts, {
    messages: 0,
    tasks: 0,
    notifications: 1,
    brain_directives: 0,
    user_profile: 1,
    board_item_feedback: 1,
  });
});

test("shaping does not mutate the input rows", () => {
  const row = { id: "m1", is_deleted: true };
  const rows: Partial<ExportRows> = { messages: [row] };
  shapeExport("user-1", rows, "2026-12-18T00:00:00.000Z");
  assert.deepEqual(row, { id: "m1", is_deleted: true });
  assert.equal("soft_deleted" in row, false);
});

test("the export file name is dated and safe when the timestamp is bad", () => {
  assert.equal(exportFileName("2026-12-18T01:02:03.000Z"), "sunday-export-2026-12-18.json");
  assert.equal(exportFileName("not-a-date"), "sunday-export-unknown-date.json");
});

test("the export route uses the session client and never the service role", () => {
  const route = readFileSync(new URL("../app/api/export/route.ts", import.meta.url), "utf8");
  assert.match(route, /from "@\/lib\/supabase\/server"/);
  assert.match(route, /createClient\(/);
  assert.match(route, /auth\.getUser\(/);
  assert.match(route, /\bEXPORT_TABLES\b/, "the route queries the shared table registry");
  assert.doesNotMatch(route, /createServiceRoleClient/);
  assert.doesNotMatch(route, /SUPABASE_SERVICE_ROLE_KEY/);
});
