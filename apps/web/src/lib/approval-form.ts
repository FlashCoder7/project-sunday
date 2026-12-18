/* Form fields and patch building for editing a pending approval.
   Pure: the card renders only what EDITABLE allows, and the server still
   validates the patch with the same table. */

import { EDITABLE } from "./approval-edit.ts";

export type EditField = {
  key: string;
  label: string;
  multiline: boolean;
};

const FIELD_LABELS: Record<string, string> = {
  summary: "Title",
  title: "Title",
  due_date: "Due date (YYYY-MM-DD)",
  start: "Start",
  end: "End",
  location: "Location",
  description: "Notes",
  to: "To",
  subject: "Subject",
  body: "Message",
  message: "Message",
  remind_at_iso: "When",
  label: "Name",
  address: "Address",
};

const MULTILINE = new Set(["description", "body"]);

/** Only the fields the server will accept for this action type, in order. */
export function editFields(actionType: string): EditField[] {
  const allowed = EDITABLE[actionType] ?? [];
  return allowed.map((key) => ({
    key,
    label: FIELD_LABELS[key] ?? key.replace(/_/g, " "),
    multiline: MULTILINE.has(key),
  }));
}

/** Starting form values, one string per editable field. */
export function initialEditValues(
  actionType: string,
  payload: Record<string, unknown>,
): Record<string, string> {
  const values: Record<string, string> = {};
  for (const field of editFields(actionType)) {
    const value = payload[field.key];
    values[field.key] = typeof value === "string" ? value : value == null ? "" : String(value);
  }
  return values;
}

export type PatchBuild =
  | { ok: true; patch: Record<string, string> }
  | { ok: false; error: string };

/** Send only the editable fields that actually changed, trimmed. */
export function buildEditPatch(
  actionType: string,
  payload: Record<string, unknown>,
  values: Record<string, string>,
): PatchBuild {
  const fields = editFields(actionType);
  if (fields.length === 0) return { ok: false, error: "This kind of action cannot be edited." };

  const patch: Record<string, string> = {};
  for (const field of fields) {
    const next = (values[field.key] ?? "").trim();
    const raw = payload[field.key];
    const previous = typeof raw === "string" ? raw : raw == null ? "" : String(raw);
    if (next !== previous) patch[field.key] = next;
  }
  if (Object.keys(patch).length === 0) return { ok: false, error: "Nothing changed." };
  return { ok: true, patch };
}
