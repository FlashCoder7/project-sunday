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
  detail?: string;         // long text (a draft body, extra facts), collapsed by default
  detailLabel?: string;
};

const MAX_ROWS = 4;
const clip = (s: string, n = 140) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const str = (v: unknown): string => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "");

/** A date for people. An unreadable one is shown as given, never as "Invalid Date". */
export function when(value: unknown, locale?: string): string {
  const raw = str(value);
  if (!raw) return "";
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return raw;
  return d.toLocaleString(locale, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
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

const rows = (...pairs: [string, string][]): Row[] =>
  pairs.filter(([, v]) => v).slice(0, MAX_ROWS).map(([label, value]) => ({ label, value: clip(value) }));

export function summarise(a: Pick<Action, "action_type" | "payload">, locale?: string): Summary {
  const p = a.payload ?? {};
  switch (a.action_type) {
    case "calendar_create":
    case "calendar_update": {
      return {
        kicker: "Calendar",
        title: str(p.summary) || "Calendar event",
        rows: rows(["When", range(p.start, p.end, locale)], ["Where", str(p.location)], ["With", Array.isArray(p.attendees) ? p.attendees.map(str).filter(Boolean).join(", ") : ""]),
        detail: str(p.description) || undefined,
        detailLabel: "Notes",
      };
    }
    case "gmail_draft":
      return {
        kicker: "Email draft",
        title: str(p.subject) || "(no subject)",
        rows: rows(["To", str(p.to)]),
        detail: str(p.body) || undefined,
        detailLabel: "Show the full draft",
      };
    case "update_profile":
      return { kicker: "Remember about you", title: str(p.content) || "Profile update", rows: rows(["Section", str(p.section)]) };
    case "brain_learn":
      return { kicker: "Remember a rule", title: str(p.directive) || "New rule", rows: rows(["Applies to", str(p.scope) || "general"]) };
    case "save_place":
      return { kicker: "Remember a place", title: str(p.label) || "Place", rows: rows(["Address", str(p.address)]) };
    case "schedule_reminder":
      return { kicker: "Reminder", title: str(p.message) || str(p.text) || str(p.summary) || "Reminder", rows: rows(["When", when(p.remind_at_iso, locale)]) };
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
      const at = a.action_type === "calendar_create" ? s.rows.find((r) => r.label === "When")?.value : "";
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
