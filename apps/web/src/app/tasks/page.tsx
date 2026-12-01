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
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Distinguishes "still loading" from "genuinely empty": without it the empty
  // state flashed before the first query returned, which reads as bad news.
  const [loaded, setLoaded] = useState(false);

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

      const { data, error: loadErr } = await supabase
        .from("tasks")
        .select("*")
        .eq("user_id", user.id)
        .in("status", ACTIVE_STATUSES)
        .eq("is_archived", false)
        .order("created_at", { ascending: false });

      if (cancelled) return;
      if (loadErr) {
        setError(`Failed to load tasks: ${loadErr.message}`);
        setLoaded(true);
        return;
      }
      if (data) {
        setTasks(data.filter(isTask));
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

  // Sorted once, then filtered — so the counts below are read off the same
  // rows the list shows, not off a second pass with its own rules.
  const active = useMemo(() => sortTasksByDueDate(tasks), [tasks]);
  const visible = useMemo(
    () => active.filter((t) => matchesTaskFilter(t, filter, now)),
    [active, filter, now]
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

  return (
    <div className="tasks-shell">
      <div className="tasks-list">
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

        {loaded && visible.map((task) => {
          const badge = priorityBadge(task.priority);
          const done = task.status === "done";
          return (
            <div key={task.id} className="tasks-row" data-done={done || undefined}>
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
                <div className="t-md tasks-title" data-done={done || undefined}>
                  {task.title}
                </div>
                <div className="row gap-3 t-xs tasks-meta">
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
                </div>
              </div>

              {badge && <span className={badge.className}>{badge.label}</span>}
            </div>
          );
        })}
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
