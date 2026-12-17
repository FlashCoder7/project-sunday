import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { SCOPE_CHIP, scopeChip } from "./scopes.ts";

test("SCOPE_CHIP covers exactly the worker's VALID_SCOPES", () => {
  const py = readFileSync(new URL("../../../../worker/executors/brain_ops.py", import.meta.url), "utf8");
  const block = py.match(/VALID_SCOPES = \{([^}]*)\}/);
  assert.ok(block, "VALID_SCOPES not found");
  const scopes = [...block[1].matchAll(/"([a-z]+)"/g)].map((m) => m[1]).sort();
  assert.deepEqual(Object.keys(SCOPE_CHIP).sort(), scopes);
});

test("an unknown scope falls back to general", () => {
  assert.equal(scopeChip("nope"), SCOPE_CHIP.general);
});
