"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import Icon from "../components/Icon";
import { dayKey, dueLabel, getMonday, getWeekDates, isAllDay } from "./schedule";
import "./schedule.css";

type Task = {
  id: string;
  title: string;
  due_date: string | null;
  status: string;
  priority: number;
};

type CalEvent = {
  id: string;
  user_id: string;
  event_id: string;
  title: string;
  start_time: string;
  end_time: string;
  calendar_name?: string;
  location?: string;
  updated_at: string;
};

type NearbyService = {
  id: string;
  stop_name: string;
  route: string;
  headsign: string | null;
  headway_min: number | null;
  walk_min: number | null;
  source: string;
  is_hidden: boolean;
};

/* ── Helpers ───────────────────────────────────────────────── */
function formatTime(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleTimeString("en-US", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

/* ── Day selector ────────────────────────────────────────────
   Seven days of the current week. The count dots come from the same `dayKey`
   the fetch uses, so a busy day cannot light up the wrong column. */
function DaySelector({
  selected,
  onChange,
  weekCounts,
}: {
  selected: Date;
  onChange: (d: Date) => void;
  weekCounts: Record<string, number>;
}) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const days = getWeekDates(today);
  const selectedKey = dayKey(selected);
  const todayKey = dayKey(today);

  return (
    <div className="sched-days" role="group" aria-label="Pick a day">
      {days.map((d) => {
        const key = dayKey(d);
        const isSelected = key === selectedKey;
        const isToday = key === todayKey;
        const count = weekCounts[key] ?? 0;

        return (
          <button
            key={key}
            type="button"
            onClick={() => onChange(d)}
            className={`sched-day${isToday && !isSelected ? " sched-day-today" : ""}`}
            aria-pressed={isSelected}
            aria-label={d.toLocaleDateString("en-US", {
              weekday: "long",
              day: "numeric",
              month: "long",
            })}
          >
            <span className="sched-day-name">
              {d.toLocaleDateString("en-US", { weekday: "short" })}
            </span>
            <span className="sched-day-num nums">{d.getDate()}</span>
            {/* One dot means "something is on this day". Three tiny dots read as
                an ellipsis under the number, which is what they looked like. */}
            <span className="sched-dots" aria-hidden>
              {count > 0 && <span className="sched-dot" />}
            </span>
          </button>
        );
      })}
    </div>
  );
}

/* ── Page ──────────────────────────────────────────────────── */
export default function SchedulePage() {
  const supabase = useMemo(() => createClient(), []);
  const [selectedDate, setSelectedDate] = useState(() => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d;
  });
  const [events, setEvents] = useState<CalEvent[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [loading, setLoading] = useState(true);
  // A failed load must not fall through to "Nothing scheduled": that claims the
  // day is empty when the truth is that we could not read it.
  const [loadError, setLoadError] = useState<string | null>(null);
  // Failures of a write (add or complete a task) leave the day on screen.
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const [weekCounts, setWeekCounts] = useState<Record<string, number>>({});
  const [newTaskTitle, setNewTaskTitle] = useState("");
  // What Sunday believes runs near home. Shown so a wrong or missing route is
  // visible rather than only surfacing as a bad trip suggestion.
  const [services, setServices] = useState<NearbyService[]>([]);

  useEffect(() => {
    let cancelled = false;

    // Defined inside the effect: react-hooks/set-state-in-effect flags a
    // setState-containing function declared outside one, even an async one.
    async function loadServices() {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user || cancelled) return;
      const { data, error: servicesError } = await supabase
        .from("nearby_services")
        .select("id, stop_name, route, headsign, headway_min, walk_min, source, is_hidden")
        .eq("user_id", user.id)
        .eq("is_hidden", false)
        .order("walk_min", { ascending: true, nullsFirst: false })
        .limit(60);
      if (cancelled || servicesError || !data) return;
      setServices(data as NearbyService[]);
    }

    void loadServices().catch(() => {
      /* The day view does not depend on this; leave the section empty. */
    });

    return () => { cancelled = true; };
  }, [supabase]);

  useEffect(() => {
    let cancelled = false;

    const fetchData = async () => {
      setLoading(true);
      const { data: { user } } = await supabase.auth.getUser();
      if (cancelled) return;
      if (!user) {
        setLoading(false);
        return;
      }

      const startOfDay = new Date(selectedDate);
      startOfDay.setHours(0, 0, 0, 0);
      const endOfDay = new Date(selectedDate);
      endOfDay.setHours(23, 59, 59, 999);

      const dateStr = dayKey(selectedDate);

      const pEvents = supabase
        .from("calendar_events")
        .select("*")
        .eq("user_id", user.id)
        .gte("start_time", startOfDay.toISOString())
        .lte("start_time", endOfDay.toISOString())
        .order("start_time", { ascending: true });

      const pTasks = supabase
        .from("tasks")
        .select("id, title, due_date, status, priority")
        .eq("user_id", user.id)
        .lte("due_date", dateStr)
        .not("due_date", "is", null)
        .neq("status", "done")
        .eq("is_archived", false)
        .order("due_date", { ascending: true });

      const weekStart = getMonday(new Date());
      const weekEnd = new Date(weekStart);
      weekEnd.setDate(weekEnd.getDate() + 6);
      weekEnd.setHours(23, 59, 59, 999);

      const pWeekEvents = supabase
        .from("calendar_events")
        .select("start_time")
        .eq("user_id", user.id)
        .gte("start_time", weekStart.toISOString())
        .lte("start_time", weekEnd.toISOString());

      const pWeekTasks = supabase
        .from("tasks")
        .select("due_date")
        .eq("user_id", user.id)
        .gte("due_date", dayKey(weekStart))
        .lte("due_date", dayKey(weekEnd))
        .neq("status", "done")
        .eq("is_archived", false);

      const [resEvents, resTasks, resWeekEvents, resWeekTasks] = await Promise.all([
        pEvents,
        pTasks,
        pWeekEvents,
        pWeekTasks,
      ]);

      if (cancelled) return;

      if (resEvents.error || resTasks.error) {
        setLoadError("Couldn't load this day. Check your connection and try again.");
        setEvents([]);
        setTasks([]);
        setLoading(false);
        return;
      }

      setLoadError(null);
      setEvents(resEvents.data || []);
      setTasks(resTasks.data || []);

      const counts: Record<string, number> = {};
      (resWeekEvents.data || []).forEach((e) => {
        const key = dayKey(new Date(e.start_time));
        counts[key] = (counts[key] || 0) + 1;
      });
      (resWeekTasks.data || []).forEach((t) => {
        if (t.due_date) counts[t.due_date] = (counts[t.due_date] || 0) + 1;
      });
      setWeekCounts(counts);

      setLoading(false);
    };

    void fetchData();

    let channelEvents: ReturnType<typeof supabase.channel> | null = null;
    let channelTasks: ReturnType<typeof supabase.channel> | null = null;

    const setupRealtime = async () => {
      if (cancelled) return;
      const { data: { session } } = await supabase.auth.getSession();
      if (cancelled) return;
      if (session?.access_token) {
        await supabase.realtime.setAuth(session.access_token);
      }

      channelEvents = supabase.channel("calendar_events_changes")
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "calendar_events" },
          () => { if (!cancelled) void fetchData(); }
        )
        .on("system", { event: "disconnect" }, () => {
          setTimeout(() => { if (!cancelled) setupRealtime(); }, 3000);
        })
        .subscribe();

      channelTasks = supabase.channel("tasks_changes")
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "tasks" },
          () => { if (!cancelled) void fetchData(); }
        )
        .subscribe();
    };

    void setupRealtime();

    return () => {
      cancelled = true;
      if (channelEvents) supabase.removeChannel(channelEvents);
      if (channelTasks) supabase.removeChannel(channelTasks);
    };
  }, [supabase, selectedDate, reload]);

  const dateLabel = selectedDate.toLocaleDateString("en-US", {
    weekday: "long",
    day: "numeric",
    month: "long",
  });
  const selectedKey = dayKey(selectedDate);

  const handleAddTask = async () => {
    const title = newTaskTitle.trim();
    if (!title) return;
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;
    const optimisticTask: Task = {
      id: crypto.randomUUID(),
      title,
      due_date: selectedKey,
      status: "open",
      priority: 0,
    };
    setTasks((prev) => [...prev, optimisticTask]);
    setNewTaskTitle("");
    const { error: insertError } = await supabase.from("tasks").insert({
      user_id: user.id,
      title,
      due_date: selectedKey,
      status: "open",
      priority: 0,
    });
    if (insertError) {
      setTasks((prev) => prev.filter((t) => t.id !== optimisticTask.id));
      setError("Couldn't add that task. Try again.");
    }
  };

  const handleCompleteTask = async (taskId: string) => {
    // Optimistic update
    setTasks((prev) => prev.filter((t) => t.id !== taskId));

    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;

    const { error: updateError } = await supabase
      .from("tasks")
      .update({ status: "done" })
      .eq("id", taskId)
      .eq("user_id", user.id);
    if (updateError) setError("Couldn't complete that task. Try again.");
  };

  return (
    <div className="page">
      <header className="page-header">
        <Link href="/" className="back-link" aria-label="Back to Today">
          <Icon name="arrow-left" size={20} />
        </Link>
        <div className="sched-head">
          <h1 className="page-title">Schedule</h1>
          <p className="t-sm muted sched-sub">{dateLabel}</p>
        </div>
      </header>

      <DaySelector selected={selectedDate} onChange={setSelectedDate} weekCounts={weekCounts} />

      {loadError && (
        <div className="error-bar sched-error" role="alert">
          <span>{loadError}</span>
          <button
            type="button"
            className="btn sched-retry"
            onClick={() => setReload((n) => n + 1)}
          >
            Try again
          </button>
        </div>
      )}

      {error && (
        <div className="error-bar sched-error" role="alert">
          {error}
        </div>
      )}

      {loading ? (
        <div className="col gap-3" aria-busy="true" aria-label="Loading schedule">
          {[0, 1, 2].map((i) => (
            <span key={i} className="skeleton sched-skel" />
          ))}
        </div>
      ) : loadError ? null : (
        <div className="col sched-body">
          <div className="sched-add">
            <input
              type="text"
              className="field"
              placeholder="Add a task for this day"
              aria-label="New task for this day"
              value={newTaskTitle}
              onChange={(e) => setNewTaskTitle(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") void handleAddTask(); }}
            />
            <button
              type="button"
              className="btn btn-primary sched-add-btn"
              onClick={() => void handleAddTask()}
              disabled={!newTaskTitle.trim()}
              aria-label="Add task"
            >
              <Icon name="plus" size={20} />
            </button>
          </div>

          {events.length === 0 && tasks.length === 0 ? (
            <div className="empty">
              <p>Nothing scheduled</p>
              <p className="t-2xs">Enjoy the free time.</p>
            </div>
          ) : (
            <>
              {tasks.length > 0 && (
                <section>
                  <div className="section-head">
                    <h2 className="label sched-section-title">Tasks due</h2>
                    <span className="t-2xs faint nums">{tasks.length}</span>
                  </div>
                  <div className="grouped-list">
                    {tasks.map((task) => (
                      <div key={task.id} className="grouped-list-item sched-task">
                        <button
                          type="button"
                          className="tap sched-check"
                          onClick={() => void handleCompleteTask(task.id)}
                          aria-label={`Mark “${task.title}” done`}
                        >
                          <span aria-hidden className="sched-check-dot" />
                        </button>
                        <div className="sched-task-body">
                          <div className="t-md sched-task-title">{task.title}</div>
                          <div className="t-xs muted">{dueLabel(task.due_date, selectedKey)}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {events.length > 0 && (
                <section>
                  <div className="section-head">
                    <h2 className="label sched-section-title">Schedule</h2>
                    <span className="t-2xs faint nums">{events.length}</span>
                  </div>
                  <div className="col gap-3">
                    {events.map((event) => (
                      <article key={event.id} className="card sched-event">
                        <h3 className="t-md sched-event-title">{event.title}</h3>
                        <div className="sched-meta">
                          <span className="sched-meta-item">
                            <Icon name="clock" size={14} />
                            {isAllDay(event.start_time) && isAllDay(event.end_time)
                              ? "All day"
                              : `${formatTime(event.start_time)} – ${formatTime(event.end_time)}`}
                          </span>
                          {event.calendar_name && (
                            <span className="sched-meta-item">
                              <Icon name="calendar" size={14} />
                              {event.calendar_name}
                            </span>
                          )}
                          {event.location && (
                            <span className="sched-meta-item sched-meta-loc">
                              <Icon name="map-pin" size={14} />
                              {event.location}
                            </span>
                          )}
                        </div>
                      </article>
                    ))}
                  </div>
                </section>
              )}
            </>
          )}
        </div>
      )}

      {services.length > 0 && (
        <section className="sched-services">
          <div className="section-head">
            <h2 className="label sched-section-title">Services near home</h2>
          </div>
          <p className="t-xs muted sched-service-note">
            What Sunday searches when planning a trip. Refreshed weekly.
          </p>
          <div className="col gap-3">
            {Object.entries(
              services.reduce<Record<string, NearbyService[]>>((acc, service) => {
                (acc[service.stop_name] ||= []).push(service);
                return acc;
              }, {})
            ).map(([stopName, atStop]) => (
              <div key={stopName} className="card">
                <div className="sched-service-head">
                  <span className="t-sm sched-service-stop">{stopName}</span>
                  {atStop[0].walk_min !== null && (
                    <span className="t-xs muted sched-service-walk">
                      {atStop[0].walk_min} min walk
                    </span>
                  )}
                </div>
                <div className="sched-chips">
                  {atStop.map((service) => (
                    <span
                      key={service.id}
                      className={`chip sched-chip${service.source === "user" ? " sched-chip-user" : ""}`}
                      title={service.source === "user" ? "Added by you" : "Found by Sunday"}
                    >
                      <strong>{service.route}</strong>
                      {service.headsign && (
                        <span className="sched-chip-src">to {service.headsign}</span>
                      )}
                      {/* Silent when unknown: a made-up frequency would be read
                          as fact and change when someone leaves the house. */}
                      {service.headway_min ? (
                        <span className="sched-chip-src">~{service.headway_min}m</span>
                      ) : null}
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
