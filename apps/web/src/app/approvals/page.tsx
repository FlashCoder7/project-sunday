"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { APPROVAL_HOLD_SECONDS, ACTION_TIER_COLORS } from "@/lib/constants";
import Icon from "../components/Icon";
import "./approvals.css";

type Tier = "auto" | "approve" | "hold";

type Action = {
  id: string;
  action_type: string;
  payload: Record<string, unknown>;
  status: string;
  approved: boolean | null;
  tier: Tier;
  error: Record<string, unknown> | null;
  created_at: string;
  approved_at: string | null;
  executed_at: string | null;
};

const TYPE_LABELS: Record<string, string> = {
  file_read: "File Read",
  file_list: "File List",
  file_write: "File Write",
  file_delete: "File Delete",
  calendar_query: "Calendar Read",
  calendar_create: "Calendar Create",
  calendar_delete: "Calendar Delete",
  gmail_search: "Gmail Search",
  gmail_draft: "Gmail Draft",
  gmail_send: "Gmail Send",
  shell_cmd: "Shell",
  update_profile: "Update Profile",
  web_fetch: "Web Fetch",
  brain_learn: "Remember a Rule",
  schedule_reminder: "Reminder",
  save_place: "Remember a Place",
};

// A tier is a label, not a fill: the chip carries the colour and keeps the
// text readable, where a solid pill forced white on three different fills.
const TIER_CHIP: Record<Tier, string> = {
  auto: "chip chip-warning",
  approve: "chip chip-primary",
  hold: "chip chip-danger",
};

function isAction(x: unknown): x is Action {
  if (!x || typeof x !== "object") return false;
  const o = x as Record<string, unknown>;
  return typeof o.id === "string" && typeof o.action_type === "string";
}

function statusBadge(a: Action): { text: string; className: string } {
  if (a.status === "executed")  return { text: "Executed", className: "chip chip-success" };
  if (a.status === "failed")    return { text: "Failed",   className: "chip chip-danger" };
  if (a.status === "denied")    return { text: "Denied",   className: "chip" };
  if (a.status === "approved" || a.status === "processing")
    return { text: "Running", className: "chip chip-primary" };
  if (a.status === "awaiting_approval")
    return { text: "Pending", className: "chip" };
  return { text: a.status, className: "chip" };
}

/* ── Collapsible payload viewer ────────────────────────── */
function PayloadView({ action_type, payload }: { action_type: string; payload: Record<string, unknown> }) {
  const [open, setOpen] = useState(false);
  const json = JSON.stringify(payload, null, 2);
  const preview = JSON.stringify(payload);
  const isLong = preview.length > 80;

  if (action_type === "gmail_draft") {
    return (
      <div className="approvals-box">
        <div className="approvals-field">
          <strong className="muted">To:</strong> {String(payload.to || "")}
        </div>
        <div className="approvals-field">
          <strong className="muted">Subject:</strong> {String(payload.subject || "")}
        </div>
        <div className="approvals-body">{String(payload.body || "")}</div>
      </div>
    );
  }

  if (action_type === "calendar_create") {
    return (
      <div className="approvals-box">
        <div className="approvals-box-title">{String(payload.summary || "")}</div>
        <div className="row gap-2 muted t-sm approvals-meta">
          <Icon name="calendar" size={16} /> <span>{new Date(String(payload.start || "")).toLocaleString([], {weekday: 'short', month: 'short', day: 'numeric', hour: '2-digit', minute:'2-digit'})}</span>
        </div>
        {!!payload.location && <div className="row gap-2 muted t-sm approvals-meta"><Icon name="map-pin" size={16} /> <span>{String(payload.location)}</span></div>}
        {!!payload.description && <div className="approvals-desc">{String(payload.description)}</div>}
      </div>
    );
  }

  return (
    <div className="approvals-payload">
      {isLong ? (
        <details open={open} onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}>
          <summary className="approvals-summary">
            {open ? "Hide payload" : "Show payload"}
          </summary>
          <pre className="approvals-json">{json}</pre>
        </details>
      ) : (
        <pre className="approvals-json">{json}</pre>
      )}
    </div>
  );
}

export default function ApprovalsPage() {
  const supabase = useMemo(() => createClient(), []);

  const [actions, setActions] = useState<Action[]>([]);
  const [loading, setLoading] = useState(true);
  const [acting, setActing] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [armed, setArmed] = useState<{ id: string; expiresAt: number } | null>(null);
  // 0 until the countdown starts. `Date.now()` in the initial value is an
  // impure call during render — React may render twice and get two different
  // "nows" — and it was never needed: nothing reads `now` unless `armed` is
  // set, and arming starts the interval that fills it in.
  const [now, setNow] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const seen = new Set<string>();

    const channel = supabase
      .channel("action-queue-realtime")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "action_queue" },
        (payload) => {
          if (payload.eventType === "INSERT" && isAction(payload.new)) {
            const row = payload.new;
            if (row.tier === "auto") return;
            if (seen.has(row.id)) return;
            seen.add(row.id);
            setActions((prev) => [row, ...prev]);
          } else if (payload.eventType === "UPDATE" && isAction(payload.new)) {
            const row = payload.new;
            setActions((prev) => prev.map((a) => (a.id === row.id ? row : a)));
          }
        }
      )
      .subscribe();

    (async () => {
      const { data, error: loadErr } = await supabase
        .from("action_queue")
        .select("*")
        .neq("tier", "auto")
        .order("created_at", { ascending: false })
        .limit(50);

      if (cancelled) return;
      if (loadErr) {
        setError(`Failed to load: ${loadErr.message}`);
        setLoading(false);
        return;
      }
      if (data) {
        const rows = (data as unknown[]).filter(isAction);
        rows.forEach((r) => seen.add(r.id));
        setActions(rows);
      }
      setLoading(false);
    })();

    return () => {
      cancelled = true;
      supabase.removeChannel(channel);
    };
  }, [supabase]);

  const approveById = useCallback(async (id: string) => {
    setActing(id);
    setError(null);
    try {
      const res = await fetch(`/api/actions/${id}/approve`, { method: "POST" });
      if (!res.ok) {
        const body = await res.json().catch(() => ({ error: "request failed" }));
        setError(`Approve failed: ${body.error}`);
      }
    } finally {
      setActing(null);
    }
  }, []);

  // One effect, not two. The countdown and the thing it counts down TO belong
  // together: splitting them meant a second effect whose body called setState
  // synchronously on every tick, which is the cascading-render pattern React
  // now rejects. Inside an interval callback it is an ordinary update.
  useEffect(() => {
    if (!armed) return;
    const i = setInterval(() => {
      const t = Date.now();
      setNow(t);
      if (t >= armed.expiresAt) {
        clearInterval(i);
        setArmed(null);
        void approveById(armed.id);
      }
    }, 100);
    return () => clearInterval(i);
  }, [armed, approveById]);

  async function denyById(id: string) {
    setActing(id);
    setError(null);
    try {
      const res = await fetch(`/api/actions/${id}/deny`, { method: "POST" });
      if (!res.ok) {
        const body = await res.json().catch(() => ({ error: "request failed" }));
        setError(`Deny failed: ${body.error}`);
      }
    } finally {
      setActing(null);
    }
  }

  function handleApprove(action: Action) {
    if (action.tier === "hold") {
      // Both from the same instant, in an event handler where reading the
      // clock is fine. Seeding `now` here rather than waiting for the
      // interval's first tick stops the countdown flashing a wrong number for
      // its first 100ms.
      const startedAt = Date.now();
      setNow(startedAt);
      setArmed({ id: action.id, expiresAt: startedAt + APPROVAL_HOLD_SECONDS * 1000 });
    } else {
      void approveById(action.id);
    }
  }

  const pending = actions.filter((a) => a.status === "awaiting_approval");
  const resolved = actions.filter((a) => a.status !== "awaiting_approval");

  return (
    <div className="page">
      <header className="page-header approvals-head">
        <div>
          <h1 className="page-title">Approval Queue</h1>
          <p className="muted t-sm approvals-sub">Actions execute only after your approval.</p>
        </div>
      </header>

      {error && (
        <div className="error-bar approvals-error" role="alert">
          {error}
        </div>
      )}

      <section className="approvals-pending">
        <h2 className="approvals-section-title">
          Pending {pending.length > 0 && `(${pending.length})`}
        </h2>

        {loading && (
          <div className="col gap-3" aria-busy="true">
            <div className="card approvals-skel">
              <div className="skeleton approvals-skel-chip" />
              <div className="skeleton approvals-skel-line" />
              <div className="skeleton approvals-skel-block" />
            </div>
            <div className="card approvals-skel">
              <div className="skeleton approvals-skel-chip" />
              <div className="skeleton approvals-skel-line" />
              <div className="skeleton approvals-skel-block" />
            </div>
          </div>
        )}

        {!loading && pending.length === 0 && (
          <div className="empty">No pending actions — all clear.</div>
        )}

        <div className="col gap-3">
          {pending.map((action) => {
            const typeLabel = TYPE_LABELS[action.action_type] ?? action.action_type;
            const isArmed = armed?.id === action.id;
            const remaining = isArmed ? Math.max(0, Math.ceil((armed.expiresAt - now) / 1000)) : 0;

            return (
              <div key={action.id} className="card" style={{
                borderLeft: `3px solid ${ACTION_TIER_COLORS[action.tier]}`,
              }}>
                {/* Header */}
                <div className="row gap-2 approvals-card-head">
                  <span className={TIER_CHIP[action.tier]}>{action.tier}</span>
                  <span className="t-sm approvals-type">{typeLabel}</span>
                  <span className="approvals-time">
                    {new Date(action.created_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                  </span>
                </div>

                {/* Payload */}
                <PayloadView action_type={action.action_type} payload={action.payload} />

                {/* Actions */}
                <div className="row gap-2 approvals-actions">
                  {isArmed ? (
                    <>
                      <button onClick={() => setArmed(null)} className="btn">Cancel</button>
                      <button disabled className="btn btn-danger nums">Executing in {remaining}s…</button>
                    </>
                  ) : (
                    <>
                      <button
                        disabled={acting === action.id}
                        onClick={() => denyById(action.id)}
                        className="btn">Deny</button>
                      <button
                        disabled={acting === action.id}
                        onClick={() => handleApprove(action)}
                        className={action.tier === "hold" ? "btn btn-danger" : "btn btn-primary"}>
                        {acting === action.id ? "…" : action.tier === "hold" ? "Approve (hold)" : "Approve"}
                      </button>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {resolved.length > 0 && (
        <section>
          <h2 className="approvals-section-title">History</h2>
          <div className="col gap-2">
            {resolved.map((action) => {
              const badge = statusBadge(action);
              const typeLabel = TYPE_LABELS[action.action_type] ?? action.action_type;
              return (
                <div key={action.id} className="card card-tight row t-sm approvals-history-row" style={{
                  borderLeft: `3px solid ${ACTION_TIER_COLORS[action.tier]}`,
                }}>
                  <span className="approvals-history-type">{typeLabel}</span>
                  <span className="approvals-history-payload">
                    {JSON.stringify(action.payload).slice(0, 60)}
                  </span>
                  <span className={`${badge.className} approvals-history-chip`}>{badge.text}</span>
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
