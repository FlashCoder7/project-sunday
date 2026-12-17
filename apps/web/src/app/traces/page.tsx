"use client";

/**
 * Traces — how Sunday reached an answer.
 *
 * The loop chains up to five tool steps per message, and only the `final` row
 * reaches chat. That is deliberate (a five-step answer should arrive as one
 * message) but it leaves the transcript unable to say what ran, what failed, or
 * why it stopped. `agent_turns` holds every step; this reads it back.
 *
 * Three bounded queries rather than a PostgREST embed: the run index, the
 * termination rows for exactly those runs, and the prompts they came from.
 * The embed would be one query fewer and one silent failure mode more — if the
 * FK ever stopped resolving, the whole page would go blank instead of one
 * label.
 *
 * Styling comes from globals.css and traces.css; this file carries none.
 */

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/client";
import Icon, { type IconName } from "../components/Icon";
import ErrorText from "./ErrorText";
import "./traces.css";

/* ── Shapes ─────────────────────────────────────────────── */

const TURN_TYPES = ["thought", "tool_call", "tool_result", "final", "loop_break"] as const;
type TurnType = (typeof TURN_TYPES)[number];

type TurnRow = {
  id: string;
  run_id: string;
  message_id: string | null;
  step_index: number;
  type: TurnType;
  tool_name: string | null;
  args: unknown;
  result: string | null;
  error: string | null;
  model: string | null;
  latency_ms: number | null;
  created_at: string;
};

function isTurnRow(x: unknown): x is TurnRow {
  if (!x || typeof x !== "object") return false;
  const o = x as Record<string, unknown>;
  return (
    typeof o.id === "string" &&
    typeof o.run_id === "string" &&
    typeof o.type === "string" &&
    (TURN_TYPES as readonly string[]).includes(o.type) &&
    typeof o.created_at === "string"
  );
}

const RUN_LIMIT = 25;
const RESULT_CLAMP = 400;

/* ── Formatting ─────────────────────────────────────────── */

function formatWhen(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const time = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  const sameDay = d.toDateString() === new Date().toDateString();
  return sameDay ? time : `${d.toLocaleDateString([], { day: "numeric", month: "short" })} ${time}`;
}

function formatMs(ms: number | null): string {
  if (ms === null || ms === undefined) return "";
  return ms < 1000 ? `${ms}ms` : `${(ms / 1000).toFixed(1)}s`;
}

/* ── Termination reasons ────────────────────────────────── */
/* The `error` strings agent_loop.py writes on a loop_break row. A run with no
   loop_break row simply ran to an answer. */

type Tone = "ok" | "warn" | "bad";

function terminationLabel(brk: TurnRow | undefined): { text: string; tone: Tone } {
  if (!brk) return { text: "Completed", tone: "ok" };
  const e = (brk.error ?? "").trim();
  if (e === "cap-hit") return { text: "Hit the 5-round cap", tone: "warn" };
  if (e === "no-progress")
    return { text: "Called the same tool twice with identical arguments", tone: "warn" };
  if (e === "write-tier-halt")
    return {
      text: brk.tool_name ? `Queued ${brk.tool_name} for approval` : "Queued a write for approval",
      tone: "ok",
    };
  if (e === "budget-exhausted") return { text: "Daily budget exhausted", tone: "warn" };
  if (e.startsWith("degraded-"))
    return { text: `Degraded to ${e.slice("degraded-".length)} — chat only, no further tools`, tone: "warn" };
  // Anything else is a model error. Its verbatim text sits below the verdict,
  // cut to 300 characters, so the chip stays a short verdict.
  return { text: e ? "Run failed" : "Stopped", tone: "bad" };
}

/* Two different absences, and saying "cleared" for both would be a lie half the
   time. `message_id` is nullable: a run that never had a message (a scheduled
   job driving the loop) is not a run whose message was deleted. */
function missingPromptLabel(run: TurnRow): string {
  return run.message_id ? "(message deleted)" : "(background run — no message)";
}

/* ── Long text, clamped ─────────────────────────────────── */

function ClampedText({ text, mono = false }: { text: string; mono?: boolean }) {
  const [open, setOpen] = useState(false);
  const long = text.length > RESULT_CLAMP;
  const shown = open || !long ? text : `${text.slice(0, RESULT_CLAMP)}…`;

  return (
    <div>
      <pre className={`trace-text${mono ? " trace-text-mono" : ""}`}>{shown}</pre>
      {long && (
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="link-btn trace-more"
        >
          {open ? "Show less" : `Show all ${text.length.toLocaleString()} characters`}
        </button>
      )}
    </div>
  );
}

/* ── One step ───────────────────────────────────────────── */

const STEP_META: Record<TurnType, { icon: IconName; label: string }> = {
  thought: { icon: "thought", label: "Thought" },
  tool_call: { icon: "wrench", label: "Called" },
  tool_result: { icon: "file", label: "Result" },
  loop_break: { icon: "stop", label: "Stopped" },
  final: { icon: "check", label: "Answer" },
};

function StepRow({ step }: { step: TurnRow }) {
  const meta = STEP_META[step.type];
  const args =
    step.type === "tool_call" && step.args && typeof step.args === "object"
      ? JSON.stringify(step.args, null, 2)
      : null;

  return (
    <div className="trace-step">
      <span className="trace-step-icon">
        <Icon name={meta.icon} size={16} />
      </span>

      <div className="trace-step-body">
        <div className="trace-step-head">
          <span className="trace-step-label">{meta.label}</span>
          {step.tool_name && (
            <span className="trace-tool">{step.tool_name}</span>
          )}
          {step.latency_ms !== null && (
            <span className="trace-latency">{formatMs(step.latency_ms)}</span>
          )}
        </div>

        {args && <ClampedText text={args} mono />}

        {step.type === "loop_break" ? (
          <>
            <div className="trace-break" data-tone={terminationLabel(step).tone}>
              {terminationLabel(step).text}
            </div>
            <ErrorText text={step.error} />
          </>
        ) : (
          <>
            <ErrorText text={step.error} />
            {step.result && <ClampedText text={step.result} />}
          </>
        )}
      </div>
    </div>
  );
}

/* ── One run ────────────────────────────────────────────── */

function RunCard({
  run,
  prompt,
  breakRow,
  supabase,
}: {
  run: TurnRow;
  prompt: string | null;
  breakRow: TurnRow | undefined;
  supabase: SupabaseClient;
}) {
  const [open, setOpen] = useState(false);
  const [steps, setSteps] = useState<TurnRow[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reason = terminationLabel(breakRow);

  const toggle = async () => {
    const next = !open;
    setOpen(next);
    if (!next || steps || loading) return;

    setLoading(true);
    setError(null);
    // Ordered by created_at, not step_index: several rows share one step index
    // (a tool_call and its tool_result are both step N).
    const { data, error: err } = await supabase
      .from("agent_turns")
      .select("*")
      .eq("run_id", run.run_id)
      .order("created_at", { ascending: true });
    setLoading(false);
    if (err) {
      setError(`Could not load those steps: ${err.message}`);
      return;
    }
    setSteps((data ?? []).filter(isTurnRow));
  };

  return (
    <div className="card trace-run">
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        className="trace-toggle"
      >
        {/* Spans, not divs: a <button>'s content model is phrasing content. */}
        <span className="trace-toggle-body">
          <span
            className={`trace-prompt${prompt ? "" : " trace-prompt-missing"}`}
          >
            {prompt ?? missingPromptLabel(run)}
          </span>

          <span className="trace-meta">
            <span className="trace-chip" data-tone={reason.tone}>
              {reason.text}
            </span>
            <span>{formatWhen(run.created_at)}</span>
            {run.model && run.model !== "system" && <span>{run.model}</span>}
            {run.latency_ms !== null && <span>{formatMs(run.latency_ms)}</span>}
          </span>
        </span>

        <span className="trace-chevron" aria-hidden="true">
          <Icon name="chevron-right" size={16} />
        </span>
      </button>

      {breakRow?.error && (
        <div className="trace-steps">
          <ErrorText text={breakRow.error} />
        </div>
      )}

      {open && (
        <div className="trace-steps">
          {loading && (
            <div className="col gap-2" aria-busy="true" aria-label="Loading steps">
              <span className="skeleton trace-skel" />
              <span className="skeleton trace-skel" />
            </div>
          )}
          {error && (
            <p className="error-bar" role="alert">
              {error}
            </p>
          )}
          {steps?.map((s) => <StepRow key={s.id} step={s} />)}
        </div>
      )}
    </div>
  );
}

/* ── Page ───────────────────────────────────────────────── */

export default function TracesPage() {
  const supabase = useMemo(() => createClient(), []);
  const [runs, setRuns] = useState<TurnRow[]>([]);
  const [breaks, setBreaks] = useState<Record<string, TurnRow>>({});
  const [prompts, setPrompts] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // The loader lives inside the effect on purpose. Lifting it to a useCallback
  // and calling it from the effect trips react-hooks/set-state-in-effect: the
  // rule cannot see past a call boundary to tell that every setState here
  // happens after an await. Refresh re-runs it by bumping `reloadKey`.
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;

    const load = async () => {
      // Every loop exit writes exactly one `final`, so this IS the list of runs.
      const { data: finals, error: finalsErr } = await supabase
        .from("agent_turns")
        .select("*")
        .eq("type", "final")
        .order("created_at", { ascending: false })
        .limit(RUN_LIMIT);
      if (cancelled) return;

      if (finalsErr) {
        setError(`Could not load traces: ${finalsErr.message}`);
        setLoading(false);
        return;
      }

      const rows = (finals ?? []).filter(isTurnRow);
      if (rows.length === 0) {
        setRuns(rows);
        setLoading(false);
        return;
      }

      const runIds = rows.map((r) => r.run_id);
      const messageIds = Array.from(
        new Set(rows.map((r) => r.message_id).filter((id): id is string => typeof id === "string"))
      );

      // Termination rows for exactly these runs — uses idx_agent_turns_run_id.
      const [{ data: breakRows }, { data: msgRows }] = await Promise.all([
        supabase.from("agent_turns").select("*").eq("type", "loop_break").in("run_id", runIds),
        messageIds.length
          ? supabase.from("messages").select("id, content").in("id", messageIds)
          : Promise.resolve({ data: [] as { id: string; content: string }[] }),
      ]);
      if (cancelled) return;

      const byRun: Record<string, TurnRow> = {};
      for (const row of (breakRows ?? []).filter(isTurnRow)) byRun[row.run_id] = row;

      const byId: Record<string, string> = {};
      for (const m of msgRows ?? []) {
        if (m && typeof m.id === "string" && typeof m.content === "string") byId[m.id] = m.content;
      }

      // Set together: showing the runs before their prompts arrive would flash
      // "(message deleted)" across every card, which reads as data loss.
      setBreaks(byRun);
      setPrompts(byId);
      setRuns(rows);
      setLoading(false);
    };

    // Without this, a rejection anywhere in `load` — a dropped connection
    // during the second stage, say — is swallowed by the un-awaited call and
    // the page sits on "Loading…" forever with nothing to show for it.
    void load().catch((e: unknown) => {
      if (cancelled) return;
      setError(e instanceof Error ? `Could not load traces: ${e.message}` : "Could not load traces.");
      setLoading(false);
    });

    return () => {
      cancelled = true;
    };
  }, [supabase, reloadKey]);

  return (
    <div className="page">
      <header className="page-header">
        <Link href="/settings" className="back-link" aria-label="Back to Settings">
          <Icon name="arrow-left" size={20} />
        </Link>
        <h1 className="page-title">Traces</h1>
        <button
          type="button"
          onClick={() => {
            setLoading(true);
            setError(null);
            setReloadKey((k) => k + 1);
          }}
          className="btn trace-refresh"
        >
          Refresh
        </button>
      </header>

      <p className="t-sm muted trace-sub">
        Each answer, and the steps it took to get there.
      </p>

      {error && (
        <div className="error-bar trace-alert" role="alert">
          {error}
        </div>
      )}

      {loading && runs.length === 0 && (
        <div className="col gap-3" aria-busy="true" aria-label="Loading traces">
          {[0, 1, 2].map((i) => (
            <span key={i} className="skeleton trace-skel-run" />
          ))}
        </div>
      )}

      {!loading && runs.length === 0 && !error && (
        <div className="empty">
          <p>No traces yet.</p>
          <p className="t-2xs">Sunday writes one of these every time it answers.</p>
        </div>
      )}

      <div className="col gap-3">
        {runs.map((run) => (
          <RunCard
            key={run.id}
            run={run}
            prompt={run.message_id ? (prompts[run.message_id] ?? null) : null}
            breakRow={breaks[run.run_id]}
            supabase={supabase}
          />
        ))}
      </div>
    </div>
  );
}
