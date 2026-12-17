"use client";

import { useId, useState } from "react";
import {
  Option, Leg, clock, duration, isDriven, legTone, STRATEGY_LABELS,
} from "./types";

/**
 * One journey, as a card.
 *
 * The leave time is the largest thing on it, because "when do I need to walk
 * out of the door" is the question almost every trip is really asking. The
 * arrival is second. Everything else — walking, waiting, changes — is the
 * detail you check once you have decided, so it reads as a quiet row rather
 * than competing with the two numbers that matter.
 *
 * Styling comes from globals.css and travel.css; this file carries none.
 */

function LegRow({ leg }: { leg: Leg }) {
  return (
    <li className="travel-leg" data-tone={legTone(leg.mode)}>
      <span className="t-xs faint nums travel-leg-time">{clock(leg.depart)}</span>
      <span aria-hidden="true" className="travel-leg-dot" />
      <span className="t-sm travel-leg-body">
        {leg.line ? (
          <strong className="travel-leg-line">
            {leg.mode} {leg.line}
          </strong>
        ) : (
          <span className="muted">{leg.mode}</span>
        )}
        <span className="muted">
          {" "}
          {leg.minutes} min{leg.to ? ` → ${leg.to}` : ""}
        </span>
      </span>
    </li>
  );
}

function Stat({ value, label }: { value: string; label: string }) {
  return (
    <div className="col travel-stat">
      <span className="t-sm nums">{value}</span>
      <span className="label">{label}</span>
    </div>
  );
}

export default function OptionCard({
  option,
  best,
  carFreeAnchor,
}: {
  option: Option;
  best: boolean;
  /** True when this is the best option that involves no car at all. */
  carFreeAnchor: boolean;
}) {
  const [open, setOpen] = useState(best);
  const stepsId = useId();
  const driven = isDriven(option);
  const label = STRATEGY_LABELS[option.strategy ?? ""] ?? "";

  return (
    <div className={`card col gap-3${best ? " card-accent" : ""}`}>
      <div className="row gap-3 travel-opt-head">
        <div className="travel-opt-leave">
          <div className="label">Leave</div>
          <div className="t-lg nums travel-leave-time">
            {clock(option.depart)}
          </div>
          <div className="t-sm muted travel-arrive">
            arrive {clock(option.arrive)} · {duration(option.duration_min)}
          </div>
        </div>

        <div className="col gap-1 travel-opt-chips">
          {best && <span className="chip chip-primary">Best</span>}
          {carFreeAnchor && !best && (
            <span className="chip chip-success">No car</span>
          )}
          {label && (
            <span className={`chip${driven ? " chip-warning" : ""}`}>
              {label}
            </span>
          )}
        </div>
      </div>

      <div className="row travel-stats">
        <Stat value={`${option.changes}`} label={option.changes === 1 ? "change" : "changes"} />
        <Stat value={`${option.walk_min} min`} label="walking" />
        <Stat value={`${option.wait_min} min`} label="waiting" />
        {option.realtime && <Stat value="Live" label="times" />}
      </div>

      {option.legs?.length > 0 && (
        <>
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            aria-expanded={open}
            aria-controls={open ? stepsId : undefined}
            className="link-btn travel-steps-toggle"
          >
            {open ? "Hide steps" : `Show ${option.legs.length} steps`}
          </button>
          {open && (
            <ul id={stepsId} className="travel-legs">
              {option.legs.map((leg, i) => (
                <LegRow key={i} leg={leg} />
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
