"use client";
/* One approval, as a card. Waiting: the concrete values and two buttons.
   Decided: one line. The decision goes through the same API routes the Approvals
   page uses, so there is a single state (the action_queue row). */
import { useEffect, useState } from "react";
import { APPROVAL_HOLD_SECONDS } from "@/lib/constants";
import { isAction, outcome, summarise, type Action } from "@/lib/approvals";
import { buildEditPatch, editFields, initialEditValues } from "@/lib/approval-form";
import Icon, { type IconName } from "./Icon";
import "./ApprovalCard.css";

const KICKER_ICON: Record<string, IconName> = {
  Task: "tasks",
  Calendar: "calendar",
  "Email draft": "edit",
  "Remember a rule": "pin",
  "Remember about you": "user",
  "Remember a place": "map-pin",
  Reminder: "clock",
  Interview: "user",
};

export default function ApprovalCard({ action, onChanged }: { action: Action; onChanged?: () => void }) {
  const [busy, setBusy] = useState<"approve" | "deny" | "revise" | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Hold-tier actions get a short window to change your mind before they run.
  const [armedUntil, setArmedUntil] = useState<number | null>(null);
  const [now, setNow] = useState(0);
  // The revise route returns the updated row; show it at once while the parent
  // reload catches up. A new parent row (or a status change) always wins.
  const [revised, setRevised] = useState<{ base: Action; action: Action } | null>(null);
  const current =
    revised && revised.base === action && revised.action.id === action.id && revised.action.status === action.status
      ? revised.action
      : action;
  const [editing, setEditing] = useState(false);
  const [values, setValues] = useState<Record<string, string>>(() =>
    initialEditValues(action.action_type, action.payload),
  );
  const [denyOpen, setDenyOpen] = useState(false);
  const [note, setNote] = useState("");

  const decide = async (kind: "approve" | "deny", denyNote = "") => {
    setBusy(kind);
    setError(null);
    try {
      const res = await fetch(`/api/actions/${current.id}/${kind}`, {
        method: "POST",
        ...(kind === "deny"
          ? {
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ note: denyNote.trim() }),
            }
          : {}),
      });
      if (!res.ok) {
        const body: { error?: unknown } | null = await res.json().catch(() => null);
        const msg = body && typeof body.error === "string" ? body.error : "request failed";
        setError(`${kind === "approve" ? "Approve" : "Deny"} failed: ${msg}`);
        // The row may already be resolved; ask again so the card can catch up.
        onChanged?.();
        return;
      }
      if (kind === "deny") {
        setDenyOpen(false);
        setNote("");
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

  const revise = async () => {
    const built = buildEditPatch(current.action_type, current.payload, values);
    if (!built.ok) {
      setError(built.error);
      return;
    }
    setBusy("revise");
    setError(null);
    try {
      const res = await fetch(`/api/actions/${current.id}/revise`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ patch: built.patch }),
      });
      const body: { error?: unknown; action?: unknown } | null = await res.json().catch(() => null);
      if (!res.ok) {
        const msg = body && typeof body.error === "string" ? body.error : "request failed";
        setError(`Edit failed: ${msg}`);
        // The row may already be resolved; ask again so the card can catch up.
        onChanged?.();
        return;
      }
      if (body && isAction(body.action)) setRevised({ base: action, action: body.action });
      setEditing(false);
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
    // `decide` is recreated each render but only reads `current.id`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [armedUntil]);

  const done = outcome(current);
  if (done) {
    const icon: IconName = done.tone === "ok" ? "check" : done.tone === "bad" ? "alert" : done.tone === "busy" ? "clock" : "x";
    return (
      <div className={`appr-done ${done.tone}`} role="status">
        <Icon name={icon} size={16} />
        <span>{done.text}</span>
      </div>
    );
  }

  const s = summarise(current);
  const fields = editFields(current.action_type);
  const canEdit = fields.length > 0;
  const edited = Boolean(current.revised_at);
  const hold = current.tier === "hold";
  const armed = armedUntil !== null;
  const seconds = armed ? Math.max(0, Math.ceil((armedUntil - now) / 1000)) : 0;

  return (
    <article className="appr" aria-label={`Approval needed: ${s.title}`}>
      <div className="appr-kicker">
        <Icon name={KICKER_ICON[s.kicker] ?? "approvals"} size={16} />
        {s.kicker}
        {edited && <span className="chip chip-primary appr-edited">Edited</span>}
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
      {error && <div className="error-bar appr-error" role="alert">{error}</div>}
      {editing ? (
        <form
          className="appr-form"
          onSubmit={(e) => {
            e.preventDefault();
            void revise();
          }}
        >
          {fields.map((field) => (
            <label key={field.key} className="appr-field">
              <span className="label">{field.label}</span>
              {field.multiline ? (
                <textarea
                  className="field appr-textarea"
                  rows={3}
                  value={values[field.key] ?? ""}
                  onChange={(e) => setValues((v) => ({ ...v, [field.key]: e.target.value }))}
                  disabled={busy !== null}
                />
              ) : (
                <input
                  className="field"
                  type="text"
                  value={values[field.key] ?? ""}
                  onChange={(e) => setValues((v) => ({ ...v, [field.key]: e.target.value }))}
                  disabled={busy !== null}
                />
              )}
            </label>
          ))}
          <div className="appr-actions">
            <button type="submit" className="btn btn-primary" disabled={busy !== null}>
              {busy === "revise" ? "Saving…" : "Save changes"}
            </button>
            <button
              type="button"
              className="btn"
              disabled={busy !== null}
              onClick={() => {
                setEditing(false);
                setError(null);
              }}
            >
              Cancel
            </button>
          </div>
        </form>
      ) : denyOpen ? (
        <form
          className="appr-form"
          onSubmit={(e) => {
            e.preventDefault();
            void decide("deny", note);
          }}
        >
          <label className="appr-field">
            <span className="label">Note for Sunday (optional)</span>
            <textarea
              className="field appr-textarea"
              rows={2}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Say what to change instead"
              disabled={busy !== null}
            />
          </label>
          <div className="appr-actions">
            <button type="submit" className="btn" disabled={busy !== null}>
              {busy === "deny" ? "Denying…" : "Deny"}
            </button>
            <button
              type="button"
              className="btn"
              disabled={busy !== null}
              onClick={() => {
                setDenyOpen(false);
                setNote("");
                setError(null);
              }}
            >
              Cancel
            </button>
          </div>
        </form>
      ) : (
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
          <button
            className="btn"
            disabled={busy !== null || armed}
            onClick={() => {
              setDenyOpen(true);
              setEditing(false);
              setError(null);
            }}
          >
            Deny
          </button>
          {canEdit && (
            <button
              className="btn"
              disabled={busy !== null || armed}
              onClick={() => {
                setValues(initialEditValues(current.action_type, current.payload));
                setEditing(true);
                setDenyOpen(false);
                setError(null);
              }}
            >
              Edit
            </button>
          )}
        </div>
      )}
      {hold && !armed && <div className="appr-hold">This one waits {APPROVAL_HOLD_SECONDS} seconds after you tap, so you can undo.</div>}
    </article>
  );
}
