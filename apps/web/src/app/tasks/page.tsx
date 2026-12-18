"use client";

import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import Icon from "../components/Icon";
import {
  type Task,
  isTask,
  PRIORITY_LABELS,
  PRIORITY_COLORS,
  priorityBadge,
  sortTasksByDueDate,
  parseTaskFilter,
  matchesTaskFilter,
} from "@/lib/tasks";
import { groupTasksByAttention, nearestProgressStep, taskProgress, PROGRESS_STEPS } from "@/lib/task-progress";
import { awaitingApprovalLabel, countAwaitingTaskCreates } from "@/lib/task-approvals";
import "./tasks.css";

/**
 * "Active" is a product rule, not a type rule: an in-progress task is still
 * yours to do, a cancelled one is not. It lives in the query, where an
 * exclusion is visible, rather than in `isTask`, where it would be silent.
 */
const ACTIVE_STATUSES = ["open", "in_progress"];

function FilterChip({
  href,
  label,
  count,
  active,
  tone,
}: {
  href: string;
  label: string;
  count: number;
  active: boolean;
  tone?: "chip-danger" | "chip-warning";
}) {
  const className = active ? `chip ${tone ?? "chip-primary"}` : "chip";
  return (
    <Link
      href={href}
      className={`${className} tasks-filter`}
      aria-current={active ? "page" : undefined}
    >
      {label} · {count}
    </Link>
  );
}

function TaskSkeleton() {
  return (
    <div className="col gap-2" aria-busy="true">
      {[0, 1, 2].map((i) => (
        <div key={i} className="tasks-row">
          <span className="skeleton tasks-skel-dot" />
          <div className="col gap-2 tasks-body">
            <span className="skeleton tasks-skel-title" />
            <span className="skeleton tasks-skel-meta" />
          </div>
        </div>
      ))}
    </div>
  );
}

function TasksPageInner() {
  const supabase = useMemo(() => createClient(), []);
  const search = useSearchParams();
  const filter = parseTaskFilter(search.get("filter"));

  const [tasks, setTasks] = useState<Task[]>([]);
  const [awaitingTaskApprovals, setAwaitingTaskApprovals] = useState(0);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Distinguishes "still loading" from "genuinely empty": without it the empty
  // state flashed before the first query returned, which reads as bad news.
  const [loaded, setLoaded] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editProgress, setEditProgress] = useState(0);
  const [editNextStep, setEditNextStep] = useState("");
  const [editError, setEditError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Read by the polling fallback below, which closes over its initial value
  // and so cannot use state to decide whether Realtime is carrying updates.
  const liveRef = useRef(false);

  // Same clock as Today: ticking, so "late" cannot go stale overnight, and one
  // value shared by the chip counts and the filtered rows so they cannot
  // disagree. Safe to seed in an initialiser — the server render has no rows to
  // count, so nothing it produces depends on the hour.
  const [now, setNow] = useState<Date>(() => new Date());
  useEffect(() => {
    const every = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(every);
  }, []);

  useEffect(() => {
    let cancelled = false;
    let channel: ReturnType<typeof supabase.channel> | null = null;
    let pollInterval: number | undefined;

    const loadTasks = async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user || cancelled) return;

      const [tasksRes, approvalsRes] = await Promise.all([
        supabase
          .from("tasks")
          .select("*")
          .eq("user_id", user.id)
          .in("status", ACTIVE_STATUSES)
          .eq("is_archived", false)
          .order("created_at", { ascending: false }),
        supabase
          .from("action_queue")
          .select("action_type,status")
          .eq("user_id", user.id)
          .eq("status", "awaiting_approval")
          .eq("action_type", "task_create"),
      ]);

      if (cancelled) return;
      if (!approvalsRes.error && approvalsRes.data) {
        setAwaitingTaskApprovals(countAwaitingTaskCreates(approvalsRes.data));
      }
      if (tasksRes.error) {
        setError(`Failed to load tasks: ${tasksRes.error.message}`);
        setLoaded(true);
        return;
      }
      if (tasksRes.data) {
        setTasks(tasksRes.data.filter(isTask));
      }
      setLoaded(true);
    };

    const { data: authListener } = supabase.auth.onAuthStateChange(
      (_event, session) => {
        if (session?.access_token) {
          supabase.realtime.setAuth(session.access_token);
        }
      }
    );

    void (async () => {
      const { data: { session } } = await supabase.auth.getSession();
      if (cancelled) return;
      if (session?.access_token) {
        await supabase.realtime.setAuth(session.access_token);
      }

      channel = supabase
        .channel("tasks-realtime")
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "tasks" },
          () => {
            void loadTasks();
          }
        )
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "action_queue" },
          () => {
            void loadTasks();
          }
        )
        .subscribe((status, err) => {
          if (cancelled) return;
          if (status === "SUBSCRIBED") {
            liveRef.current = true;
            void loadTasks();
          } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
            liveRef.current = false;
            setError(`Realtime unavailable: ${err?.message ?? status}. Refresh to see updates.`);
            void loadTasks();
          }
        });

      // Only a fallback. Realtime already fires on every change to `tasks`, so
      // polling on top of it re-read the table every five seconds forever —
      // most of them against no tasks at all.
      pollInterval = setInterval(() => {
        if (liveRef.current) return;
        void loadTasks();
      }, 5000) as unknown as number;
    })();

    return () => {
      cancelled = true;
      clearInterval(pollInterval);
      authListener.subscription.unsubscribe();
      if (channel) supabase.removeChannel(channel);
    };
  }, [supabase]);

  const addTask = async () => {
    if (!input.trim() || loading) return;
    const text = input.trim();
    setInput("");
    setLoading(true);
    setError(null);

    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error("Not authenticated");

      const { error: insertErr } = await supabase
        .from("tasks")
        .insert({
          user_id: user.id,
          title: text,
          priority: 2,
          status: "open",
          is_archived: false,
          // `flexibility_score` is deliberately omitted: the column is NOT NULL
          // DEFAULT 3 with CHECK 1..5, so the old explicit 0 failed the
          // constraint and every insert from this screen was rejected.
        });

      if (insertErr) throw insertErr;
    } catch (e) {
      setError(`Failed to create task: ${e instanceof Error ? e.message : "unknown error"}`);
    } finally {
      setLoading(false);
    }
  };

  const toggleTask = async (task: Task) => {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error("Not authenticated");

      const newStatus = task.status === "open" ? "done" : "open";
      const completedAt = newStatus === "done" ? new Date().toISOString() : null;

      const { error: updateErr } = await supabase
        .from("tasks")
        .update({
          status: newStatus,
          completed_at: completedAt,
        })
        .eq("id", task.id)
        .eq("user_id", user.id);

      if (updateErr) throw updateErr;
    } catch (e) {
      setError(`Failed to update task: ${e instanceof Error ? e.message : "unknown error"}`);
    }
  };

  const openEditor = (task: Task) => {
    if (saving) return;
    setEditingId(task.id);
    setEditProgress(nearestProgressStep(taskProgress(task)));
    setEditNextStep(task.next_step ?? "");
    setEditError(null);
  };

  const closeEditor = () => {
    if (saving) return;
    setEditingId(null);
    setEditError(null);
  };

  const saveTask = async (task: Task) => {
    if (saving) return;
    setSaving(true);
    setEditError(null);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error("Not authenticated");

      const reviewedAt = new Date().toISOString();
      const nextStep = editNextStep.trim().slice(0, 200);
      const updates = {
        progress_pct: editProgress,
        next_step: nextStep || null,
        last_reviewed_at: reviewedAt,
        ...(editProgress === 100 ? { status: "done", completed_at: reviewedAt } : {}),
      };

      const { error: updateErr } = await supabase
        .from("tasks")
        .update(updates)
        .eq("id", task.id)
        .eq("user_id", user.id);

      if (updateErr) throw updateErr;

      if (editProgress === 100) {
        setTasks((prev) => prev.filter((t) => t.id !== task.id));
      } else {
        setTasks((prev) =>
          prev.map((t) =>
            t.id === task.id
              ? { ...t, progress_pct: editProgress, next_step: nextStep || null, last_reviewed_at: reviewedAt }
              : t
          )
        );
      }
      setEditingId(null);
    } catch (e) {
      setEditError(`Failed to update task: ${e instanceof Error ? e.message : "unknown error"}`);
    } finally {
      setSaving(false);
    }
  };

  // Sorted once, then filtered — so the counts below are read off the same
  // rows the list shows, not off a second pass with its own rules.
  const active = useMemo(() => sortTasksByDueDate(tasks), [tasks]);
  const visible = useMemo(
    () => active.filter((t) => matchesTaskFilter(t, filter, now)),
    [active, filter, now]
  );
  const { attention, rest } = useMemo(
    () => groupTasksByAttention(visible, now),
    [visible, now]
  );
  const lateCount = useMemo(
    () => active.filter((t) => matchesTaskFilter(t, "late", now)).length,
    [active, now]
  );
  const todayCount = useMemo(
    () => active.filter((t) => matchesTaskFilter(t, "today", now)).length,
    [active, now]
  );

  const emptyMessage =
    filter === "late"
      ? "Nothing overdue."
      : filter === "today"
        ? "Nothing due today."
        : "No active tasks.";
  const awaitingLabel = awaitingApprovalLabel(awaitingTaskApprovals);

  const renderTask = (task: Task) => {
    const badge = priorityBadge(task.priority);
    const done = task.status === "done";
    const pct = taskProgress(task);
    const editing = editingId === task.id;
    const nextStep = task.next_step?.trim();
    return (
      <div
        key={task.id}
        className="tasks-row"
        data-done={done || undefined}
        data-editing={editing || undefined}
        onClick={(e) => {
          if ((e.target as HTMLElement).closest("button")) return;
          if (!editing) openEditor(task);
        }}
      >
        <button
          type="button"
          onClick={() => void toggleTask(task)}
          aria-label={done ? `Mark “${task.title}” not done` : `Mark “${task.title}” done`}
          aria-pressed={done}
          className="tap tasks-check-btn"
        >
          <span aria-hidden className="tasks-check" data-done={done || undefined}>
            {done && <Icon name="check" size={12} />}
          </span>
        </button>

        <div className="tasks-body">
          <button
            type="button"
            className="tasks-open"
            onClick={() => { if (!editing) openEditor(task); }}
            aria-expanded={editing}
            aria-label={`Edit task: ${task.title}, ${pct}% complete${nextStep ? `, next step: ${nextStep}` : ""}`}
          >
            <span className="t-md tasks-title" data-done={done || undefined}>
              {task.title}
            </span>
            <span className="row gap-3 t-xs tasks-meta">
              {/* 4 and 5 are carried by the badge, so the word "Priority" is
                  not repeated. 1–3 have no badge, so they need the text. */}
              {task.priority <= 3 && (
                <span style={{ color: PRIORITY_COLORS[task.priority] }}>
                  {PRIORITY_LABELS[task.priority]}
                </span>
              )}
              {task.category && (
                <span className="faint">
                  {task.category}
                </span>
              )}
              {task.due_date && (
                <span className="faint">
                  Due {task.due_date}
                </span>
              )}
            </span>
            <span className="tasks-progress" aria-hidden="true">
              <span className="tasks-progress-fill" style={{ width: `${pct}%` }} />
            </span>
            {nextStep && (
              <span className="tasks-next t-sm muted">Next: {nextStep}</span>
            )}
          </button>

          {editing && (
            <div className="tasks-editor">
              <div className="tasks-editor-field">
                <span className="label">Progress</span>
                <div className="tasks-progress-options" role="group" aria-label="Progress">
                  {PROGRESS_STEPS.map((step) => (
                    <button
                      key={step}
                      type="button"
                      className={`chip tasks-progress-option${editProgress === step ? " chip-primary" : ""}`}
                      aria-pressed={editProgress === step}
                      onClick={() => setEditProgress(step)}
                      disabled={saving}
                    >
                      {step}%
                    </button>
                  ))}
                </div>
              </div>
              <label className="tasks-editor-field">
                <span className="label">Next step</span>
                <input
                  className="field"
                  type="text"
                  maxLength={200}
                  value={editNextStep}
                  onChange={(e) => setEditNextStep(e.target.value)}
                  placeholder="What happens next?"
                  disabled={saving}
                />
              </label>
              {editError && <div className="error-bar" role="alert">{editError}</div>}
              <div className="tasks-editor-actions">
                <button type="button" className="btn btn-primary" disabled={saving} onClick={() => { void saveTask(task); }}>
                  {saving ? "Saving…" : "Save"}
                </button>
                <button type="button" className="btn" disabled={saving} onClick={closeEditor}>
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>

        {badge && <span className={badge.className}>{badge.label}</span>}
      </div>
    );
  };

  return (
    <div className="tasks-shell">
      <div className="tasks-list">
        {awaitingLabel && (
          <Link href="/approvals" className="tasks-approval-note tappable">
            <Icon name="approvals" size={18} />
            <span className="tasks-approval-copy">
              <span className="tasks-approval-title">Awaiting approval</span>
              <span className="tasks-approval-detail">{awaitingLabel}</span>
            </span>
            <Icon name="chevron-right" size={16} />
          </Link>
        )}
        <div className="row gap-2 tasks-filters">
          <FilterChip href="/tasks" label="All" count={active.length} active={filter === "all"} />
          <FilterChip
            href="/tasks?filter=late"
            label="Late"
            count={lateCount}
            active={filter === "late"}
            tone="chip-danger"
          />
          <FilterChip
            href="/tasks?filter=today"
            label="Due today"
            count={todayCount}
            active={filter === "today"}
            tone="chip-warning"
          />
        </div>

        {!loaded && <TaskSkeleton />}

        {loaded && visible.length === 0 && !error && (
          <div className="empty">
            <p>{emptyMessage}</p>
            {filter !== "all" && (
              <div className="tasks-empty-link">
                <Link href="/tasks" className="link-btn">Show all tasks</Link>
              </div>
            )}
          </div>
        )}

        {loaded && visible.length > 0 && (
          <>
            {attention.length > 0 && (
              <section className="tasks-group" aria-labelledby="tasks-attention-heading">
                <h2 id="tasks-attention-heading" className="tasks-group-title">Needs attention</h2>
                {attention.map(renderTask)}
              </section>
            )}
            {rest.length > 0 && (
              <section className="tasks-group" aria-label={attention.length > 0 ? "Other tasks" : undefined}>
                {attention.length > 0 && <h2 className="tasks-group-title">Other tasks</h2>}
                {rest.map(renderTask)}
              </section>
            )}
          </>
        )}
      </div>

      {error && (
        <div className="error-bar tasks-error" role="alert">
          {error}
        </div>
      )}

      <div className="tasks-composer">
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void addTask();
            }
          }}
          placeholder="Add a new task..."
          className="field tasks-input"
        />
        <button
          onClick={() => void addTask()}
          disabled={loading || !input.trim()}
          aria-label="Add task"
          className="tasks-send"
        >
          <Icon name="plus" size={16} />
        </button>
      </div>
    </div>
  );
}

/**
 * `useSearchParams()` must sit under a Suspense boundary or the production
 * build fails; `login/page.tsx` uses the same shape for its `?next=`.
 */
export default function TasksPage() {
  return (
    <Suspense fallback={null}>
      <TasksPageInner />
    </Suspense>
  );
}
