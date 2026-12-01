/**
 * PS-49: turn `agent_turns` rows into the lines shown under a live answer.
 *
 * The contract is in `docs/design/tickets.md` ("PS-49 live steps"). Two rules
 * drive everything here:
 *
 * - A call and its result are one line. They share `step_index`, and a thought
 *   shares that index too, so grouping is keyed by the tool step alone.
 * - Steps are telemetry, not the answer. Tool `args` and `result` never reach a
 *   line — only the tool's label, a one-line thought, and the fact that a step
 *   failed. Traces remains the place that shows the raw material.
 *
 * Pure functions, no React and no database: `steps.test.ts` runs with `node --test`.
 */

export const STEP_TYPES = ["thought", "tool_call", "tool_result", "final", "loop_break"] as const;
export type StepType = (typeof STEP_TYPES)[number];

export type StepRow = {
  id: string;
  step_index: number;
  type: StepType;
  tool_name: string | null;
  /** A thought keeps its text here; a tool result's output is never shown. */
  result: string | null;
  error: string | null;
  created_at: string;
};

export type StepState = "running" | "done" | "failed" | "stopped";

export type StepLine = {
  key: string;
  text: string;
  state: StepState;
  /** The only extra line a step may add, and only when something went wrong. */
  note: string | null;
};

/** A thought is one line, cut here. The full text stays in Traces. */
export const THOUGHT_MAX = 90;
export const VISIBLE_LINES = 5;
export const FAILED_NOTE = "failed, trying another way";
export const STOPPED_TEXT = "Stopped early";

const TOOL_LABELS: Record<string, string> = {
  brain_learn: "Remembering a rule",
  calendar_create: "Adding a calendar event",
  calendar_delete: "Deleting a calendar event",
  calendar_query: "Checking your calendar",
  calendar_update: "Updating a calendar event",
  file_delete: "Deleting a file",
  file_list: "Listing files",
  file_read: "Reading a file",
  file_write: "Writing a file",
  gmail_draft: "Drafting an email",
  gmail_priority_scan: "Scanning your inbox",
  gmail_read_body: "Reading an email",
  gmail_search: "Searching your email",
  gmail_send: "Sending an email",
  leave_by: "Working out when to leave",
  nearby_services: "Looking for nearby services",
  plan_route: "Planning your route",
  save_place: "Saving a place",
  schedule_reminder: "Setting a reminder",
  shell_cmd: "Running a command",
  task_create: "Adding a task",
  task_list: "Checking your tasks",
  task_update: "Updating a task",
  transit_departures: "Checking departures",
  travel_directions: "Working out directions",
  trip_plan: "Planning a trip",
  update_profile: "Updating your profile",
  web_fetch: "Reading a web page",
  web_search: "Searching the web",
};

/**
 * A known tool gets the words the owner would use; an unknown one gets its own
 * name with the underscores removed, so a new executor still reads as a step
 * instead of disappearing. `null` is a call the loop never named.
 */
export function labelForTool(tool: string | null | undefined): string {
  if (!tool) return "Working";
  const known = TOOL_LABELS[tool];
  if (known) return known;
  const words = tool.replace(/_/g, " ").trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : "Working";
}

/** One line, trimmed, at most `max` characters including the ellipsis. */
export function oneLine(text: string | null | undefined, max: number): string {
  const flat = (text ?? "").replace(/\s+/g, " ").trim();
  if (flat.length <= max) return flat;
  return `${flat.slice(0, max - 1).trimEnd()}…`;
}

export function isStepRow(x: unknown): x is StepRow {
  if (!x || typeof x !== "object") return false;
  const o = x as Record<string, unknown>;
  return (
    typeof o.id === "string" &&
    typeof o.step_index === "number" &&
    typeof o.type === "string" &&
    (STEP_TYPES as readonly string[]).includes(o.type) &&
    (o.tool_name === null || typeof o.tool_name === "string") &&
    (o.result === null || typeof o.result === "string") &&
    (o.error === null || typeof o.error === "string") &&
    typeof o.created_at === "string"
  );
}

/**
 * Rows arrive from a select and from Realtime, so the same row can be seen
 * twice. Keep the first, then order by the loop's own numbering: `step_index`
 * first, and `created_at` within a step (a call and its result share an index).
 */
function orderedUnique(rows: readonly StepRow[]): StepRow[] {
  const seen = new Set<string>();
  const unique: StepRow[] = [];
  for (const row of rows) {
    if (seen.has(row.id)) continue;
    seen.add(row.id);
    unique.push(row);
  }
  return unique.sort(
    (a, b) => a.step_index - b.step_index || a.created_at.localeCompare(b.created_at)
  );
}

/**
 * The lines under an answer in progress. `final` is not a step (it means the
 * answer is being written), and an unknown type is ignored rather than guessed
 * at.
 */
export function foldTurns(rows: readonly StepRow[]): StepLine[] {
  const lines: StepLine[] = [];
  const toolLines = new Map<string, StepLine>();

  const closeRunning = () => {
    for (const line of toolLines.values()) {
      if (line.state === "running") line.state = "stopped";
    }
  };

  for (const row of orderedUnique(rows)) {
    if (row.type === "thought") {
      const text = oneLine(row.result, THOUGHT_MAX);
      if (text) lines.push({ key: `thought-${row.id}`, text, state: "done", note: null });
      continue;
    }

    if (row.type === "tool_call") {
      const line: StepLine = {
        key: `step-${row.step_index}`,
        text: labelForTool(row.tool_name),
        state: row.error ? "failed" : "running",
        note: row.error ? FAILED_NOTE : null,
      };
      toolLines.set(line.key, line);
      lines.push(line);
      continue;
    }

    if (row.type === "tool_result") {
      const key = `step-${row.step_index}`;
      const existing = toolLines.get(key);
      if (existing) {
        existing.state = row.error ? "failed" : "done";
        existing.note = row.error ? FAILED_NOTE : null;
        continue;
      }
      // A result with no call: the loop's unknown-tool path writes one of
      // these. It still happened, so it still gets a line.
      const line: StepLine = {
        key,
        text: labelForTool(row.tool_name),
        state: row.error ? "failed" : "done",
        note: row.error ? FAILED_NOTE : null,
      };
      toolLines.set(key, line);
      lines.push(line);
      continue;
    }

    if (row.type === "loop_break") {
      // `error` is deliberately dropped: the contract says the line is
      // "Stopped early", and the reply's own text explains what happened.
      closeRunning();
      lines.push({ key: `stop-${row.id}`, text: STOPPED_TEXT, state: "stopped", note: null });
    }
  }

  return lines;
}

/** The last `limit` lines, oldest first. */
export function windowLines(lines: readonly StepLine[], limit = VISIBLE_LINES): StepLine[] {
  return lines.slice(-limit);
}
