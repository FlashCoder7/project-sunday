/* Which fields of a queued action the owner may correct, and how a correction is
   cleaned before it replaces the payload. Pure: the API route and the edit form
   both use it, so the form can only offer what the server will accept.

   Only plain text fields, never ids or the tool name: editing `event_id` would
   point an approved update at somebody else's event. */

export const EDITABLE: Record<string, readonly string[]> = {
  calendar_create: ["summary", "start", "end", "location", "description"],
  calendar_update: ["summary", "start", "end", "location", "description"],
  gmail_draft: ["to", "subject", "body"],
  schedule_reminder: ["message", "remind_at_iso"],
  save_place: ["label", "address"],
  task_create: ["title", "due_date", "description"],
};

const TIME_FIELDS = new Set(["start", "end", "remind_at_iso", "due_date"]);
const MAX_LEN = 4000;
const ISO = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2})?(\.\d+)?(Z|[+-]\d{2}:\d{2})?)?$/;

export type PatchResult =
  | { ok: true; payload: Record<string, unknown>; changed: string[] }
  | { ok: false; error: string };

/** Apply `patch` to `payload` for `actionType`. Unknown fields are an error, not ignored. */
export function applyPatch(
  actionType: string,
  payload: Record<string, unknown>,
  patch: unknown,
): PatchResult {
  const allowed = EDITABLE[actionType];
  if (!allowed) return { ok: false, error: "This kind of action cannot be edited." };
  if (!patch || typeof patch !== "object" || Array.isArray(patch)) {
    return { ok: false, error: "Nothing to change." };
  }
  const next: Record<string, unknown> = { ...payload };
  const changed: string[] = [];
  for (const [k, v] of Object.entries(patch as Record<string, unknown>)) {
    if (!allowed.includes(k)) return { ok: false, error: `"${k}" cannot be edited.` };
    if (typeof v !== "string") return { ok: false, error: `"${k}" must be text.` };
    const s = v.trim();
    if (s.length > MAX_LEN) return { ok: false, error: `"${k}" is too long.` };
    if (TIME_FIELDS.has(k) && !ISO.test(s)) return { ok: false, error: `"${k}" is not a valid date/time.` };
    if (s !== payload[k]) { next[k] = s; changed.push(k); }
  }
  if (changed.length === 0) return { ok: false, error: "Nothing changed." };
  return { ok: true, payload: next, changed };
}
