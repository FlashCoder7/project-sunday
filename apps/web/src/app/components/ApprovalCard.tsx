"use client";
/* One approval, as a card. Waiting: the concrete values and two buttons.
   Decided: one line. The decision goes through the same API routes the Approvals
   page uses, so there is a single state (the action_queue row). */
import { useEffect, useState } from "react";
import { APPROVAL_HOLD_SECONDS } from "@/lib/constants";
import { outcome, summarise, type Action } from "@/lib/approvals";
import Icon, { type IconName } from "./Icon";
import "./ApprovalCard.css";

const KICKER_ICON: Record<string, IconName> = {
  Calendar: "calendar",
  "Email draft": "edit",
  "Remember a rule": "pin",
  "Remember about you": "user",
  "Remember a place": "map-pin",
  Reminder: "clock",
  Interview: "user",
};

export default function ApprovalCard({ action, onChanged }: { action: Action; onChanged?: () => void }) {
  const [busy, setBusy] = useState<"approve" | "deny" | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Hold-tier actions get a short window to change your mind before they run.
  const [armedUntil, setArmedUntil] = useState<number | null>(null);
  const [now, setNow] = useState(0);

  const decide = async (kind: "approve" | "deny") => {
    setBusy(kind);
    setError(null);
    try {
      const res = await fetch(`/api/actions/${action.id}/${kind}`, { method: "POST" });
      if (!res.ok) {
        const body = await res.json().catch(() => ({ error: "request failed" }));
        setError(`${kind === "approve" ? "Approve" : "Deny"} failed: ${body.error ?? "request failed"}`);
      }
      // The row's new status arrives through the thread's realtime channel; asking
      // again here makes the card change at once rather than on the next event.
      onChanged?.();
    } catch {
      setError("Could not reach the server. Try again.");
    } finally {
      setBusy(null);
    }
  };

  useEffect(() => {
    if (armedUntil === null) return;
    const id = setInterval(() => {
      const t = Date.now();
      setNow(t);
      if (t >= armedUntil) {
        clearInterval(id);
        setArmedUntil(null);
        void decide("approve");
      }
    }, 100);
    return () => clearInterval(id);
    // `decide` is recreated each render but only reads `action.id`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [armedUntil]);

  const done = outcome(action);
  if (done) {
    const icon: IconName = done.tone === "ok" ? "check" : done.tone === "bad" ? "alert" : done.tone === "busy" ? "clock" : "x";
    return (
      <div className={`appr-done ${done.tone}`} role="status">
        <Icon name={icon} size={16} />
        <span>{done.text}</span>
      </div>
    );
  }

  const s = summarise(action);
  const hold = action.tier === "hold";
  const armed = armedUntil !== null;
  const seconds = armed ? Math.max(0, Math.ceil((armedUntil - now) / 1000)) : 0;

  return (
    <article className="appr" aria-label={`Approval needed: ${s.title}`}>
      <div className="appr-kicker">
        <Icon name={KICKER_ICON[s.kicker] ?? "approvals"} size={16} />
        {s.kicker}
      </div>
      <div className="appr-title">{s.title}</div>
      {s.rows.length > 0 && (
        <dl className="appr-rows">
          {s.rows.map((r) => (
            <div key={r.label} style={{ display: "contents" }}>
              <dt>{r.label}</dt>
              <dd>{r.value}</dd>
            </div>
          ))}
        </dl>
      )}
      {s.preview && <p className="appr-preview">{s.preview}</p>}
      {s.detail && (
        <details className="appr-detail">
          <summary>{s.detailLabel ?? "Show more"}</summary>
          <pre>{s.detail}</pre>
        </details>
      )}
      {error && <div className="error-bar" role="alert" style={{ marginTop: "var(--space-3)" }}>{error}</div>}
      <div className="appr-actions">
        {armed ? (
          <button className="btn btn-primary" onClick={() => setArmedUntil(null)}>Undo ({seconds})</button>
        ) : (
          <button
            className="btn btn-primary"
            disabled={busy !== null}
            onClick={() => {
              if (hold) { const t = Date.now(); setNow(t); setArmedUntil(t + APPROVAL_HOLD_SECONDS * 1000); }
              else void decide("approve");
            }}
          >
            {busy === "approve" ? "Approving…" : "Approve"}
          </button>
        )}
        <button className="btn" disabled={busy !== null || armed} onClick={() => { void decide("deny"); }}>
          {busy === "deny" ? "Denying…" : "Deny"}
        </button>
      </div>
      {hold && !armed && <div className="appr-hold">This one waits {APPROVAL_HOLD_SECONDS} seconds after you tap, so you can undo.</div>}
    </article>
  );
}
