"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import OptionCard from "./option_card";
import Services from "./services";
import { Plan, Option, isDriven, clock, duration, mapLink } from "./types";
import "./travel.css";

/**
 * Travel — plan a trip, and see why each option is offered.
 *
 * Vercel cannot reach the worker on the Mac, so this does not call it. It
 * inserts a row into `travel_requests` and waits for the answer, exactly as
 * approvals and reminders already work. The worker polls every two seconds, so
 * an answer lands in roughly three to eight seconds depending on how many
 * searches the fan-out runs.
 *
 * Everything shown here comes from the structured plan the worker stores.
 * Before `travel_plans` existed the answer was rendered to a string the moment
 * it was computed, which is why this page could not have been built.
 */

const POLL_MS = 1500;
const GIVE_UP_MS = 90_000;

type When = "now" | "arrive" | "leave";
type Car = "none" | "driving" | "lift";

type CalEvent = {
  id: string;
  title: string;
  start_time: string;
  location: string | null;
};

/** The datetime-local value for "an hour from now", rounded to five minutes. */
function defaultWhen(): string {
  const d = new Date(Date.now() + 60 * 60 * 1000);
  d.setMinutes(Math.ceil(d.getMinutes() / 5) * 5, 0, 0);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export default function TravelPage() {
  const [userId, setUserId] = useState<string | null>(null);
  const [destination, setDestination] = useState("");
  const [origin, setOrigin] = useState("");
  const [useHere, setUseHere] = useState(false);
  const [when, setWhen] = useState<When>("now");
  const [at, setAt] = useState(defaultWhen);
  const [car, setCar] = useState<Car>("none");

  const [planning, setPlanning] = useState(false);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showRejected, setShowRejected] = useState(false);
  const [events, setEvents] = useState<CalEvent[]>([]);
  const [recent, setRecent] = useState<string[]>([]);

  // The poll is cleaned up on unmount and before each new plan, so leaving the
  // page mid-search cannot leave a timer writing into a dead component.
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      const supabase = createClient();
      const { data: { user } } = await supabase.auth.getUser();
      if (cancelled || !user) return;
      setUserId(user.id);

      const startOfDay = new Date();
      startOfDay.setHours(0, 0, 0, 0);
      const endOfDay = new Date(startOfDay);
      endOfDay.setDate(endOfDay.getDate() + 1);

      const [{ data: evs }, { data: plans }] = await Promise.all([
        supabase
          .from("calendar_events")
          .select("id, title, start_time, location")
          .eq("user_id", user.id)
          .gte("start_time", startOfDay.toISOString())
          .lt("start_time", endOfDay.toISOString())
          .order("start_time"),
        // Recent destinations, rather than a list you have to curate. The same
        // rows the learning job reads to work out where you actually go.
        supabase
          .from("travel_plans")
          .select("destination_label, destination_text, created_at")
          .eq("user_id", user.id)
          .eq("state", "ok")
          .order("created_at", { ascending: false })
          .limit(20),
      ]);

      if (cancelled) return;
      setEvents((evs ?? []) as CalEvent[]);
      // Deduplicated case-insensitively and capped at five: these are chips on
      // a 390px screen, and the same place typed two ways is one place.
      setRecent(
        (plans ?? [])
          .map((p) => (p.destination_label || p.destination_text || "").trim())
          .filter((n, i, arr) =>
            n && arr.findIndex((m) => m.toLowerCase() === n.toLowerCase()) === i)
          .slice(0, 5),
      );
    }

    void load();
    return () => { cancelled = true; };
  }, []);

  /**
   * Ask the phone where it is and tell the worker.
   *
   * `resolve_origin` has always preferred a live fix under fifteen minutes old
   * over the saved home address — but nothing in the app ever sent one, so
   * `user_location` was empty and that branch had never once run. The API
   * route existed the whole time with only a curl example for a caller.
   */
  const captureLocation = useCallback(async () => {
    if (!("geolocation" in navigator)) {
      setError("This browser will not share a location.");
      return false;
    }
    try {
      const pos = await new Promise<GeolocationPosition>((resolve, reject) =>
        navigator.geolocation.getCurrentPosition(resolve, reject, {
          enableHighAccuracy: true,
          timeout: 10_000,
          maximumAge: 60_000,
        }),
      );
      const res = await fetch("/api/location", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
        }),
      });
      if (!res.ok) {
        setError("Could not save your location.");
        return false;
      }
      return true;
    } catch {
      setError("Location permission was declined, so I will start from home.");
      return false;
    }
  }, []);

  const startPlan = useCallback(
    async (dest: string, opts?: { car?: Car }) => {
      if (!userId || !dest.trim()) return;
      if (timer.current) clearTimeout(timer.current);
      setPlanning(true);
      setPlan(null);
      setError(null);
      setShowRejected(false);

      const mode = opts?.car ?? car;
      let originText: string | null = origin.trim() || null;
      if (useHere) {
        // A fresh fix makes resolve_origin prefer it; if the user declines, it
        // falls back to home, which is the behaviour they already had.
        await captureLocation();
        originText = null;
      }

      const supabase = createClient();
      const iso = when === "now" ? null : new Date(at).toISOString();
      const { data, error: err } = await supabase
        .from("travel_requests")
        .insert({
          user_id: userId,
          origin_text: originText,
          destination_text: dest.trim(),
          arrive_by: when === "arrive" ? iso : null,
          depart_at: when === "leave" ? iso : null,
          car_available: mode === "driving",
          drop_off_available: mode === "lift",
        })
        .select()
        .single();

      if (err || !data) {
        setPlanning(false);
        setError(err?.message ?? "Could not ask the worker to plan this.");
        return;
      }

      const startedAt = Date.now();
      const poll = async () => {
        const { data: req } = await supabase
          .from("travel_requests")
          .select("status, plan_id, error")
          .eq("id", data.id)
          .single();

        if (!req) return;

        if (req.status === "done" && req.plan_id) {
          const { data: p } = await supabase
            .from("travel_plans").select("*").eq("id", req.plan_id).single();
          setPlan((p ?? null) as Plan | null);
          setPlanning(false);
          return;
        }
        if (req.status === "failed") {
          // The plan row is still written on failure — it carries the state
          // and, when the place was ambiguous, the candidates to choose from.
          if (req.plan_id) {
            const { data: p } = await supabase
              .from("travel_plans").select("*").eq("id", req.plan_id).single();
            setPlan((p ?? null) as Plan | null);
          }
          setError(req.error ?? "Planning failed.");
          setPlanning(false);
          return;
        }
        if (Date.now() - startedAt > GIVE_UP_MS) {
          setPlanning(false);
          setError(
            "The worker did not answer. It may be offline — check Settings for its last heartbeat.",
          );
          return;
        }
        timer.current = setTimeout(() => void poll(), POLL_MS);
      };
      timer.current = setTimeout(() => void poll(), POLL_MS);
    },
    [userId, origin, useHere, when, at, car, captureLocation],
  );

  const options: Option[] = plan?.options ?? [];
  const carFreeIndex = options.findIndex((o) => !isDriven(o));
  const destinationMap = mapLink(plan?.destination_lat, plan?.destination_lng);

  return (
    <div className="page">
      <header className="page-header">
        <h1 className="page-title">Travel</h1>
      </header>

      {events.length > 0 && (
        <section className="travel-section">
          <div className="section-head">
            <h2 className="label travel-section-title">Today</h2>
          </div>
          <div className="travel-today">
            {events.map((ev) => (
              <div key={ev.id} className="card card-tight travel-event">
                <span className="travel-event-time nums">
                  {clock(ev.start_time)}
                </span>
                <div className="travel-event-body">
                  <div className="travel-event-title">
                    {ev.title}
                  </div>
                  {ev.location && (
                    <div className="travel-event-loc">
                      {ev.location}
                    </div>
                  )}
                </div>
                {ev.location && (
                  <button
                    type="button"
                    onClick={() => {
                      setDestination(ev.location!);
                      setWhen("arrive");
                      setAt(toLocalInput(ev.start_time));
                      void startPlan(ev.location!);
                    }}
                    className="travel-pill"
                  >
                    Plan
                  </button>
                )}
              </div>
            ))}
          </div>
          <Link href="/schedule" className="travel-week">
            Full week →
          </Link>
        </section>
      )}

      {/* ── The planner ─────────────────────────────────────── */}
      <section className="card travel-planner">
        <input
          value={destination}
          onChange={(e) => setDestination(e.target.value)}
          placeholder="Where to?"
          aria-label="Destination"
          onKeyDown={(e) => { if (e.key === "Enter") void startPlan(destination); }}
          className="field"
        />

        {recent.length > 0 && (
          <div className="travel-recents">
            {recent.map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => { setDestination(r); void startPlan(r); }}
                className="travel-pill"
              >
                {r}
              </button>
            ))}
          </div>
        )}

        <div className="travel-row">
          <Segmented
            options={[["now", "Leave now"], ["arrive", "Arrive by"], ["leave", "Leave at"]]}
            value={when}
            onChange={(v) => setWhen(v as When)}
          />
          {when !== "now" && (
            <input
              type="datetime-local"
              value={at}
              onChange={(e) => setAt(e.target.value)}
              aria-label={when === "arrive" ? "Arrive by" : "Leave at"}
              className="field travel-field-time"
            />
          )}
        </div>

        <div>
          <div className="travel-label">
            Getting there
          </div>
          <Segmented
            options={[["none", "Transit only"], ["driving", "Car"], ["lift", "Drop-off"]]}
            value={car}
            onChange={(v) => setCar(v as Car)}
          />
          {/* Stated, because the difference is physical: with a lift there is
              no car to leave at a station, so parking is never offered. */}
          <p className="travel-note">
            {car === "none" && "No driving options — public transport and walking only."}
            {car === "driving" && "Adds driving to a station and parking, and driving the whole way."}
            {car === "lift" && "Adds being dropped at any stop. No parking, since the car goes home."}
          </p>
        </div>

        <label className="travel-check">
          <input type="checkbox" checked={useHere} onChange={(e) => setUseHere(e.target.checked)} />
          Start from where I am now
        </label>

        {!useHere && (
          <input
            value={origin}
            onChange={(e) => setOrigin(e.target.value)}
            placeholder="From (blank = home)"
            aria-label="Starting point"
            className="field"
          />
        )}

        <button
          type="button"
          disabled={planning || !destination.trim()}
          onClick={() => void startPlan(destination)}
          className="btn btn-primary travel-plan-btn"
        >
          {planning ? "Planning…" : "Plan"}
        </button>
      </section>

      {/* The warning card below carries plan.reason, the candidate buttons and the
          map pin. Showing the same sentence here as well printed every
          failure twice. This is for failures with no plan to explain them. */}
      {error && !plan && (
        <p className="error-bar travel-error" role="alert">
          {error}
        </p>
      )}

      {plan && plan.state !== "ok" && (
        <div className="travel-warn">
          <p className="travel-warn-text">{plan.reason}</p>

          {/* The candidates, as a choice rather than a sentence. Tapping one
              re-plans against that exact name; the pin beside it is how you
              tell two identically-named suburbs apart before you commit. */}
          {(plan.place_options?.length ?? 0) > 0 && (
            <div>
              <div className="travel-places-intro">
                Did you mean {plan.unresolved === "origin" ? "one of these to start from" : "one of these"}?
              </div>
              <ul className="travel-places">
                {plan.place_options!.map((option, i) => (
                  <li key={i} className="travel-place-row">
                    <button
                      type="button"
                      onClick={() => {
                        setDestination(option.name);
                        void startPlan(option.name);
                      }}
                      className="travel-place"
                    >
                      {option.name}
                      {option.kind && (
                        <span className="travel-place-kind"> · {option.kind}</span>
                      )}
                    </button>
                    {option.map_url && (
                      <a
                        href={option.map_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="travel-maplink"
                      >
                        Map
                      </a>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* A failure that still resolved a coordinate is the most useful
              place of all to offer the pin: "every option was implausible" and
              "it resolved 400 km away" read identically until you look. */}
          {destinationMap && (
            <p className="travel-pin">
              It searched to{" "}
              <a
                href={destinationMap}
                target="_blank"
                rel="noopener noreferrer"
                className="travel-link"
              >
                this point
              </a>
              . If that is the wrong place, name the suburb too.
            </p>
          )}
        </div>
      )}

      {plan && options.length > 0 && (
        <section className="col gap-3 travel-section">
          <div className="travel-plan-head">
            <h2 className="travel-dest">
              {plan.destination_label || plan.destination_text}
            </h2>
            <span className="travel-origin">
              from {plan.origin_label || "home"}
              {/* One tap to see where Sunday thinks it is going. Everything
                  below this line is correct *about that coordinate*, so when
                  the answer feels wrong this is the first thing to check. */}
              {destinationMap && (
                <>
                  {" · "}
                  <a
                    href={destinationMap}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="travel-link"
                  >
                    Map
                  </a>
                </>
              )}
            </span>
          </div>

          {options.map((o, i) => (
            <OptionCard key={i} option={o} best={i === 0} carFreeAnchor={i === carFreeIndex} />
          ))}

          {plan.drive && (
            <p className="travel-drive">
              Driving door to door: {duration(plan.drive.minutes)}
              {plan.drive.km ? ` (${plan.drive.km.toFixed(1)} km)` : ""}.
            </p>
          )}

          {plan.rejected?.length > 0 && (
            <>
              <button
                type="button"
                onClick={() => setShowRejected((v) => !v)}
                className="travel-rejected-toggle"
              >
                {showRejected ? "Hide" : `${plan.rejected.length} ruled out`}
              </button>
              {showRejected && (
                <ul className="travel-rejected">
                  {plan.rejected.map((r, i) => (
                    <li key={i}>
                      {r.summary?.depart ? `${clock(r.summary.depart)} — ` : ""}
                      {r.reason}
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </section>
      )}

      <Services userId={userId} />
    </div>
  );
}

/* ── Small pieces ──────────────────────────────────────────── */
function Segmented({
  options, value, onChange,
}: {
  options: [string, string][];
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <div role="radiogroup" className="seg">
      {options.map(([v, label]) => (
        <button
          key={v}
          type="button"
          role="radio"
          aria-checked={value === v}
          onClick={() => onChange(v)}
          className="seg-btn"
        >
          {label}
        </button>
      ))}
    </div>
  );
}

/** An ISO instant as the local value a datetime-local input expects. */
function toLocalInput(iso: string): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
