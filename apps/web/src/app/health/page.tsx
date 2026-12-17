"use client";

import { useCallback, useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import Link from "next/link";
import Icon, { type IconName } from "../components/Icon";
import {
  buildLabel,
  healthErrors,
  isHeartbeat,
  isWorkerStale,
  lastSeenLabel,
  type Heartbeat,
} from "./worker";
import "./health.css";

type HealthLog = {
  id: string;
  log_date: string;
  metric: string;
  value: number;
  source: string;
  created_at: string;
  meal_type: string | null;
  description: string | null;
};

/** Today, in the phone's own timezone. `log_date` is a date, not an instant. */
function localToday(): string {
  const tzOffset = new Date().getTimezoneOffset() * 60000;
  return new Date(Date.now() - tzOffset).toISOString().slice(0, 10);
}

export default function HealthPage() {
  const [supabase] = useState(() => createClient());
  const [logs, setLogs] = useState<HealthLog[]>([]);
  const [userId, setUserId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [readError, setReadError] = useState<string | null>(null);
  const [writeError, setWriteError] = useState<string | null>(null);
  const [heartbeat, setHeartbeat] = useState<Heartbeat | null>(null);
  const [heartbeatLoaded, setHeartbeatLoaded] = useState(false);
  const [heartbeatError, setHeartbeatError] = useState<string | null>(null);
  const [now, setNow] = useState<number | null>(null);

  const fetchLogs = useCallback(async (uid: string) => {
    const { data, error: err } = await supabase
      .from("health_logs")
      .select("*")
      .eq("user_id", uid)
      .eq("log_date", localToday())
      .order("created_at", { ascending: false });
    if (err) {
      setReadError(`Could not load today's log: ${err.message}`);
    } else {
      setReadError(null);
      setLogs(data ?? []);
    }
    setLoading(false);
  }, [supabase]);

  useEffect(() => {
    let cancelled = false;

    // Declared inside the effect: react-hooks/set-state-in-effect rejects a
    // setState-containing function called from an effect body, even an async
    // one, and this page had been failing lint on exactly that.
    async function start() {
      const { data: { user } } = await supabase.auth.getUser();
      if (cancelled) return;
      if (!user) {
        setLoading(false);
        return;
      }
      setUserId(user.id);
      await fetchLogs(user.id);
    }

    void start();
    return () => { cancelled = true; };
  }, [supabase, fetchLogs]);

  // The worker's last heartbeat, read on mount and every 30 s while the page
  // is open. It is a single row and the authenticated role can read it.
  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      const { data, error: err } = await supabase
        .from("mac_heartbeat")
        .select("version,last_seen")
        .eq("id", 1)
        .maybeSingle();
      if (cancelled) return;
      if (err) {
        setHeartbeatError(`Could not load worker status: ${err.message}`);
        setHeartbeatLoaded(true);
        return;
      }
      setHeartbeatError(null);
      setHeartbeat(data && isHeartbeat(data) ? data : null);
      setHeartbeatLoaded(true);
    };
    void load();
    const every = setInterval(() => { void load(); }, 30_000);
    return () => {
      cancelled = true;
      clearInterval(every);
    };
  }, [supabase]);

  // Tick the clock so "last seen" and the red state age while the page is open.
  // The first write is in a timeout, not the effect body, to avoid hydration
  // drift and the cascading-render lint rule.
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const soon = setTimeout(tick, 0);
    const every = setInterval(tick, 30_000);
    return () => {
      clearTimeout(soon);
      clearInterval(every);
    };
  }, []);

  useEffect(() => {
    if (!userId) return;
    // Scoped to this user's rows. The unfiltered subscription woke this page
    // for every row in the table, which only looked harmless because every
    // row in the table happened to be this user's.
    const channel = supabase.channel("health_logs_changes")
      .on("postgres_changes",
          { event: "*", schema: "public", table: "health_logs",
            filter: `user_id=eq.${userId}` },
          () => { void fetchLogs(userId); })
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [supabase, userId, fetchLogs]);

  /**
   * One row per (user, day, metric, meal type) — upserted, not inserted.
   *
   * That is the table's actual rule, and it was unenforceable until now:
   * nothing wrote `user_id`, and NULLs are distinct under a unique index, so
   * every insert slipped past the constraint. Writing `user_id` without this
   * change would have made the second glass of water of any day fail.
   *
   * `value` is passed as the new TOTAL rather than a delta, because an upsert
   * replaces and PostgREST cannot express `value = value + n`. The caller
   * computes it from what is already on screen.
   */
  const setLog = async (
    metric: string,
    value: number,
    mealType = "",
  ) => {
    if (!userId) return;
    const { error: err } = await supabase.from("health_logs").upsert(
      {
        user_id: userId,
        log_date: localToday(),
        metric,
        meal_type: mealType,
        value,
        source: "manual",
      },
      { onConflict: "user_id,log_date,metric,meal_type" },
    );
    if (err) {
      setWriteError(`Could not save that: ${err.message}`);
      return;
    }
    setWriteError(null);
    void fetchLogs(userId); // Optimistic refresh; realtime also catches it.
  };

  const waterToday = logs
    .filter((l) => l.metric === "water")
    .reduce((acc, l) => acc + Number(l.value || 0), 0);

  // A running total for the day, so tapping it ten times reads 2500 ml rather
  // than failing nine times.
  const addWater = () => setLog("water", waterToday + 250);
  // Idempotent by design: tapping Lunch twice means the same lunch, not an
  // error and not a second one.
  const logMeal = (meal_type: string) => setLog("meal", 0, meal_type);

  const meals = logs.filter((l) => l.metric === "meal");

  // A read that failed says nothing about the day, so the figures and Timeline
  // hide on a failed read only. A failed write keeps what the good read showed.
  const { unknown, error, workerError } = healthErrors(readError, writeError, heartbeatError);
  const workerStale =
    heartbeatLoaded && now !== null && isWorkerStale(heartbeat?.last_seen ?? null, now);

  return (
    <div className="page">
      <header className="page-header">
        <Link href="/settings" className="back-link" aria-label="Back to Settings">
          <Icon name="arrow-left" size={20} />
        </Link>
        <h1 className="page-title">Health Dashboard</h1>
      </header>

      <div className="col health-body">
        {/* Quick actions. Five 44px targets, two to a row at 390px. */}
        <section>
          <div className="section-head">
            <h2 className="t-xs muted health-section-title">Quick log</h2>
          </div>
          <div className="health-quick">
            <button type="button" onClick={addWater} className="btn health-quick-btn">
              <Icon name="droplet" size={18} /> 250 ml water
            </button>
            <button type="button" onClick={() => logMeal("breakfast")} className="btn health-quick-btn">
              <Icon name="coffee" size={18} /> Breakfast
            </button>
            <button type="button" onClick={() => logMeal("lunch")} className="btn health-quick-btn">
              <Icon name="meal" size={18} /> Lunch
            </button>
            <button type="button" onClick={() => logMeal("dinner")} className="btn health-quick-btn">
              <Icon name="meal" size={18} /> Dinner
            </button>
            <button type="button" onClick={() => logMeal("snack")} className="btn health-quick-btn">
              <Icon name="apple" size={18} /> Snack
            </button>
          </div>
        </section>

        <section>
          <div className="section-head">
            <h2 className="t-xs muted health-section-title">Today</h2>
          </div>

          {error && (
            <p className="error-bar health-error" role="alert">
              {error}
            </p>
          )}

          {loading && logs.length === 0 ? (
            <div className="col gap-3" aria-busy="true" aria-label="Loading today's log">
              <span className="skeleton health-skel" />
              <span className="skeleton health-skel" />
            </div>
          ) : unknown ? null : (
            <div className="col gap-3">
              <div className="card health-stat">
                <span className="health-stat-icon" aria-hidden="true">
                  <Icon name="droplet" size={28} />
                </span>
                <div>
                  <div className="health-value nums">{waterToday} ml</div>
                  <div className="label">Total water logged</div>
                </div>
              </div>

              <div className="card health-stat">
                <span className="health-stat-icon" aria-hidden="true">
                  <Icon name="meal" size={28} />
                </span>
                <div className="health-stat-body">
                  <div className="health-value">Meals</div>
                  {/* Capitalised only when it is meal names: the fallback is a
                      sentence, and title case makes it read like a heading. */}
                  <div className={`label${meals.length > 0 ? " health-meals" : ""}`}>
                    {meals.length > 0
                      ? meals.map((m) => m.meal_type).join(", ")
                      : "No meals logged yet"}
                  </div>
                </div>
              </div>
            </div>
          )}
        </section>

        <section hidden={unknown}>
          <div className="section-head">
            <h2 className="t-xs muted health-section-title">Timeline</h2>
            {logs.length > 0 && (
              <span className="t-2xs faint nums">{logs.length}</span>
            )}
          </div>

          {logs.length === 0 ? (
            // Not while a read is failing: "nothing logged" would be a claim
            // about a list that was never read.
            unknown ? null : (
              <div className="empty">
                <p>Nothing logged today.</p>
                <p className="t-2xs">Tap a quick-log button above to start the day.</p>
              </div>
            )
          ) : (
            <div className="grouped-list">
              {logs.map((log) => {
                const time = new Date(log.created_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
                let label = log.metric;
                let icon: IconName = "note";
                if (log.metric === "water") {
                  label = `Water (${log.value}ml)`;
                  icon = "droplet";
                }
                if (log.metric === "meal") {
                  label = `Meal (${log.meal_type})`;
                  icon = "meal";
                }

                return (
                  <div key={log.id} className="grouped-list-item">
                    <span className="health-log-icon" aria-hidden="true">
                      <Icon name={icon} size={18} />
                    </span>
                    <span className="t-sm health-log-label">{label}</span>
                    <span className="label nums health-log-time">{time}</span>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <section>
          <div className="section-head">
            <h2 className="t-xs muted health-section-title">Worker</h2>
          </div>
          {workerError ? (
            <p className="error-bar" role="alert">
              {workerError}
            </p>
          ) : !heartbeatLoaded || now === null ? (
            <span className="skeleton health-worker-skel" aria-hidden="true" />
          ) : (
            <div
              className={`card health-worker-card${workerStale ? " health-worker-stale" : ""}`}
              data-state={workerStale ? "stale" : "ok"}
            >
              <div className="health-worker-head">
                <span className="label">Build</span>
                <span className={`chip ${workerStale ? "chip-danger" : "chip-success"}`}>
                  {workerStale ? "Stale" : "Online"}
                </span>
              </div>
              <div className="t-sm health-worker-build">{buildLabel(heartbeat?.version)}</div>
              <div className="t-xs muted health-worker-seen">
                {lastSeenLabel(heartbeat?.last_seen, now)}
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
