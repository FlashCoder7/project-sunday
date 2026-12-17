"use client";

/**
 * PS-49: the steps under an answer in progress.
 *
 * The chat client knows the id of the user message it just inserted, so that
 * is the key: one Realtime subscription filtered to `message_id`, plus one
 * select so a step written before the socket was ready is not lost. `agent_turns`
 * is in the Realtime publication (migration 20261201100000) and its RLS policy
 * already limits rows to their owner.
 *
 * `args` is deliberately absent from the select. Not showing it in a line is
 * the contract; not fetching it is the guarantee.
 */

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import type { SupabaseClient } from "@supabase/supabase-js";
import Icon from "../components/Icon";
import {
  foldTurns,
  isStepRow,
  windowLines,
  type StepLine,
  type StepRow,
} from "./steps";
import { hasLoopBreak } from "./reply";

type Loaded = { messageId: string; rows: StepRow[] };

export type LiveStepsState = { lines: StepLine[]; failed: boolean };

/**
 * Rows for one message, kept for as long as the page holds that id. Every row
 * is merged by id, because the select and the socket can both deliver the same
 * one; order is settled in `foldTurns`.
 */
export function useLiveSteps(
  messageId: string | null,
  supabase: SupabaseClient
): LiveStepsState {
  const [loaded, setLoaded] = useState<Loaded | null>(null);

  useEffect(() => {
    if (!messageId) return;
    let cancelled = false;
    let channel: ReturnType<typeof supabase.channel> | null = null;

    const merge = (rows: StepRow[]) => {
      if (cancelled) return;
      setLoaded((prev) => {
        const base = prev && prev.messageId === messageId ? prev.rows : [];
        const byId = new Map(base.map((row) => [row.id, row]));
        for (const row of rows) if (!byId.has(row.id)) byId.set(row.id, row);
        return { messageId, rows: Array.from(byId.values()) };
      });
    };

    const load = async () => {
      const { data } = await supabase
        .from("agent_turns")
        .select("id,step_index,type,tool_name,result,error,created_at")
        .eq("message_id", messageId)
        .order("step_index", { ascending: true })
        .order("created_at", { ascending: true });
      if (cancelled || !data) return;
      merge((data as unknown[]).filter(isStepRow));
    };

    channel = supabase
      .channel(`live-steps-${messageId}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "agent_turns",
          filter: `message_id=eq.${messageId}`,
        },
        (payload) => {
          if (isStepRow(payload.new)) merge([payload.new]);
        }
      )
      // SUBSCRIBED fires on the first join and again after a reconnect, which
      // is exactly when the select has to catch up on what was missed.
      .subscribe((status) => {
        if (status === "SUBSCRIBED") void load();
      });

    return () => {
      cancelled = true;
      if (channel) supabase.removeChannel(channel);
    };
  }, [messageId, supabase]);

  return useMemo(() => {
    const rows = loaded && loaded.messageId === messageId ? loaded.rows : [];
    return { lines: foldTurns(rows), failed: hasLoopBreak(rows) };
  }, [loaded, messageId]);
}

export function LiveSteps({ lines }: { lines: StepLine[] }) {
  const shown = windowLines(lines);
  if (shown.length === 0) return null;

  return (
    <div className="steps" role="status" aria-live="polite">
      {shown.map((line) => (
        <div key={line.key} className="step" data-state={line.state}>
          {line.state === "running" ? (
            <span className="step-spin" aria-hidden="true" />
          ) : (
            <span className="step-mark" aria-hidden="true" />
          )}
          <span className="step-text">{line.text}</span>
          {line.note && <span className="step-note">{line.note}</span>}
        </div>
      ))}
    </div>
  );
}

/**
 * After the answer lands: the same steps, now a doorway to the full trace. A
 * turn with no rows never gets a chip — an empty "0 steps" would be a promise
 * the page cannot keep.
 */
export function StepChip({ count }: { count: number }) {
  if (count < 1) return null;
  return (
    <Link href="/traces" className="steps-chip">
      <Icon name="activity" size={16} />
      {count} {count === 1 ? "step" : "steps"}
    </Link>
  );
}
