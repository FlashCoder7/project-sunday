/* What an approval looks like to a person. Pure, no React: the card, and later the
   Approvals page, both render from this, so what you are asked to approve reads
   the same everywhere.

   Everything is built from the QUEUED PAYLOAD (what will actually run), never
   from the model's wording of it. A card that hides the real values is theatre. */

export type Tier = "auto" | "approve" | "hold";

export type Action = {
  id: string;
  action_type: string;
  payload: Record<string, unknown>;
  status: string;
  tier: Tier;
  error: Record<string, unknown> | null;
  created_at: string;
  approved_at: string | null;
  executed_at: string | null;
  revised_at?: string | null;
  thread_id?: string | null;
};

export function isAction(x: unknown): x is Action {
  if (!x || typeof x !== "object") return false;
  const o = x as Record<string, unknown>;
  return (
    typeof o.id === "string" &&
    typeof o.action_type === "string" &&
    typeof o.status === "string" &&
    typeof o.created_at === "string" &&
    !!o.payload && typeof o.payload === "object"
  );
}

export type Row = { label: string; value: string };
export type Summary = {
  kicker: string;          // what kind of request: "Calendar", "Remember a rule"
  title: string;           // the one line that says what will happen
  rows: Row[];             // the concrete values, at most four
  preview?: string;        // the first few lines of a draft, shown without opening
  detail?: string;         // long text (a draft body, extra facts), collapsed by default
  detailLabel?: string;
};

const MAX_ROWS = 4;
const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;
const clip = (s: string, n = 140) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const str = (v: unknown): string => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "");

/** A date for people. An unreadable one is shown as given, never as "Invalid Date". */
export function when(value: unknown, locale?: string): string {
  const raw = str(value);
  if (!raw) return "";
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return raw;
  return d.toLocaleString(locale, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false });
}

/** A calendar day on its own: "Tue, 1 Dec". A `YYYY-MM-DD` value is a day, not
 * UTC midnight, so it is built from its parts rather than parsed as an instant. */
export function day(value: unknown, locale?: string): string {
  const raw = str(value);
  if (!raw) return "";
  const parts = DATE_ONLY.exec(raw);
  const d = parts
    ? new Date(Number(parts[1]), Number(parts[2]) - 1, Number(parts[3]))
    : new Date(raw);
  if (Number.isNaN(d.getTime())) return raw;
  return d.toLocaleDateString(locale, { weekday: "short", day: "numeric", month: "short" });
}

// 24-hour, like the Schedule page: "15:30 – 16:15" is shorter than "3:30 PM –
// 4:15 PM" and reads the same, which matters on a 390px card.
const clock = (d: Date, locale?: string) =>
  d.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit", hour12: false });

/** The hour or two a card exists to show: "15:30 – 16:15". A date-only pair is
 * an all-day event, not midnight; a missing end shows the start alone. */
export function span(startRaw: unknown, endRaw?: unknown, locale?: string): string {
  const raw = str(startRaw);
  if (!raw) return "";
  if (DATE_ONLY.test(raw)) return "All day";
  const a = new Date(raw);
  if (Number.isNaN(a.getTime())) return raw;
  const endText = str(endRaw);
  if (!endText || DATE_ONLY.test(endText)) return clock(a, locale);
  const b = new Date(endText);
  if (Number.isNaN(b.getTime())) return clock(a, locale);
  return `${clock(a, locale)} – ${clock(b, locale)}`;
}

/** "Tue, 1 Dec, 15:30 to 16:15" on one day; both dates in full when it spans days. */
export function range(startRaw: unknown, endRaw: unknown, locale?: string): string {
  const start = when(startRaw, locale);
  const a = new Date(str(startRaw)), b = new Date(str(endRaw));
  if (!str(endRaw) || Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return start;
  if (a.toDateString() === b.toDateString()) {
    return `${start} to ${b.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" })}`;
  }
  return `${start} to ${when(endRaw, locale)}`;
}

/** How many people an event is with — the number is the useful part; the full
 * list of addresses is not something a 390px card can show honestly. */
export function people(value: unknown): string {
  const n = Array.isArray(value) ? value.length : 0;
  if (n === 0) return "";
  return n === 1 ? "1 person" : `${n} people`;
}

/** The first few lines of a body, for the card where the draft is the point.
 * Blank lines are dropped so "3 lines" means three lines of content. */
export function firstLines(text: string, max = 3): string {
  const lines = str(text)
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.trim().length > 0)
    .slice(0, max);
  return clip(lines.join("\n"), 240);
}

const rows = (...pairs: [string, string][]): Row[] =>
  pairs.filter(([, v]) => v).slice(0, MAX_ROWS).map(([label, value]) => ({ label, value: clip(value) }));

export function summarise(a: Pick<Action, "action_type" | "payload">, locale?: string): Summary {
  const p = a.payload ?? {};
  switch (a.action_type) {
    case "calendar_create":
    case "calendar_update": {
      // calendar_update often carries only the fields that change; an absent
      // start/place is not an empty one, so each row disappears on its own.
      const start = p.start ?? p.start_time;
      const end = p.end ?? p.end_time;
      return {
        kicker: "Calendar",
        title:
          str(p.summary) ||
          str(p.title) ||
          (a.action_type === "calendar_update" ? "Calendar change" : "Calendar event"),
        rows: rows(
          ["Day", day(start, locale)],
          ["Time", span(start, end, locale)],
          ["Where", str(p.location)],
          ["With", people(p.attendees)],
        ),
        detail: str(p.description) || undefined,
        detailLabel: "Notes",
      };
    }
    case "gmail_draft": {
      const body = str(p.body);
      return {
        kicker: "Email draft",
        title: str(p.subject) || "(no subject)",
        rows: rows(["To", str(p.to)]),
        preview: body ? firstLines(body) : undefined,
        detail: body || undefined,
        detailLabel: "Show full draft",
      };
    }
    case "task_create": {
      // The editable fields are the task itself: title becomes the card title,
      // due date and notes are the only rows. Category and priority are still
      // carried in the payload for the worker, but they are not what the owner
      // is being asked to confirm here. A long note keeps the readable start in
      // its row and puts the whole queued text behind a disclosure, so nothing
      // the owner is approving is hidden.
      const notes = str(p.description);
      const longNotes = notes.length > 140;
      return {
        kicker: "Task",
        title: str(p.title) || "New task",
        rows: rows(
          ["Due", day(p.due_date, locale)],
          ["Notes", notes],
        ),
        detail: longNotes ? notes : undefined,
        detailLabel: longNotes ? "Show full notes" : undefined,
      };
    }
    case "task_update": {
      // A task change is only understandable as the list of fields it touches.
      const changes = rows(
        ["Status", str(p.status)],
        ["Due", day(p.due_date, locale)],
        ["Priority", str(p.priority)],
        ["Category", str(p.category)],
      );
      return {
        kicker: "Task",
        title: str(p.title) || "Task change",
        rows: changes,
        detail: str(p.description) || undefined,
        detailLabel: "Notes",
      };
    }
    case "update_profile":
      return { kicker: "Remember about you", title: str(p.content) || "Profile update", rows: rows(["Section", str(p.section)]) };
    case "brain_learn":
      return { kicker: "Remember a rule", title: str(p.directive) || "New rule", rows: rows(["Applies to", str(p.scope) || "general"]) };
    case "save_place":
      return { kicker: "Remember a place", title: str(p.label) || "Place", rows: rows(["Address", str(p.address)]) };
    case "schedule_reminder":
      return {
        kicker: "Reminder",
        title: str(p.message) || str(p.text) || str(p.summary) || "Reminder",
        rows: rows(["When", when(p.remind_at_iso, locale)]),
      };
    case "interview_group": {
      const facts = Array.isArray(p.facts) ? p.facts : [];
      const rules = Array.isArray(p.rules) ? p.rules : [];
      const fact = (f: unknown) => str((f as Record<string, unknown>)?.content);
      const rule = (r: unknown) => str((r as Record<string, unknown>)?.directive);
      const lines = [...facts.map((f) => `About you: ${fact(f)}`), ...rules.map((r) => `Rule: ${rule(r)}`)].filter((l) => !l.endsWith(": "));
      return {
        kicker: "Interview",
        title: str(p.title) || "Interview answers",
        rows: rows(["Facts", String(facts.length)], ["Rules", String(rules.length)]),
        detail: lines.join("\n") || undefined,
        detailLabel: "Show everything it will save",
      };
    }
    default: {
      // Unknown type: show up to four plain values rather than hide the request.
      const entries = Object.entries(p).filter(([, v]) => ["string", "number", "boolean"].includes(typeof v));
      return {
        kicker: a.action_type.replace(/_/g, " "),
        title: a.action_type.replace(/_/g, " "),
        rows: rows(...entries.map(([k, v]): [string, string] => [k.replace(/_/g, " "), String(v)])),
      };
    }
  }
}

export type Outcome = { tone: "ok" | "bad" | "neutral" | "busy"; text: string };

/** The one line a decided card collapses to. Null while it is still waiting. */
export function outcome(a: Action, locale?: string): Outcome | null {
  const s = summarise(a, locale);
  const what = clip(s.title, 60);
  switch (a.status) {
    case "awaiting_approval":
      return null;
    case "approved":
    case "processing":
      return { tone: "busy", text: `Running: ${what}` };
    case "executed": {
      const at = a.action_type === "calendar_create" ? s.rows.find((r) => r.label === "Time")?.value : "";
      return { tone: "ok", text: `Done: ${what}${at ? `, ${at}` : ""}` };
    }
    case "denied":
      return { tone: "neutral", text: `Denied: ${what}` };
    case "failed": {
      const msg = str(a.error?.error) || str(a.error?.message);
      return { tone: "bad", text: `Failed: ${what}${msg ? ` (${clip(msg, 80)})` : ""}` };
    }
    default:
      return { tone: "neutral", text: `${a.status}: ${what}` };
  }
}
