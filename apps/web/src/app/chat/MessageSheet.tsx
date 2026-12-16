"use client";

// PS-59: tap a message for Copy / Make a task. A bottom sheet, so the two
// actions are 44px targets and never sit invisibly on the message itself.
// "Make a task" writes a plain open task through the user's own session, the
// same row shape the Tasks screen inserts; it never calls a model.

import { useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import Icon from "../components/Icon";
import { taskTitleFrom } from "./message";

const FEEDBACK_MS = 1200;

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : "unknown error";
}

export default function MessageSheet({
  content,
  onClose,
}: {
  content: string;
  onClose: () => void;
}) {
  const supabase = useMemo(() => createClient(), []);
  const [busy, setBusy] = useState<"copy" | "task" | null>(null);
  const [feedback, setFeedback] = useState<"copied" | "task" | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  useEffect(() => {
    if (!feedback) return;
    const id = setTimeout(onClose, FEEDBACK_MS);
    return () => clearTimeout(id);
  }, [feedback, onClose]);

  const copy = async () => {
    if (busy || feedback) return;
    setBusy("copy");
    setError(null);
    try {
      if (!navigator.clipboard?.writeText) {
        throw new Error("this browser does not allow clipboard access");
      }
      await navigator.clipboard.writeText(content);
      setFeedback("copied");
    } catch (e) {
      setError(`Could not copy the message: ${errorText(e)}`);
    } finally {
      setBusy(null);
    }
  };

  const makeTask = async () => {
    if (busy || feedback) return;
    setBusy("task");
    setError(null);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error("you are not signed in");
      const { error: insertErr } = await supabase.from("tasks").insert({
        user_id: user.id,
        title: taskTitleFrom(content),
        priority: 2,
        status: "open",
        is_archived: false,
      });
      if (insertErr) throw insertErr;
      setFeedback("task");
    } catch (e) {
      setError(`Could not create the task: ${errorText(e)}`);
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <div className="scrim" onClick={onClose} aria-hidden="true" />
      <div className="sheet msg-sheet" role="dialog" aria-modal="true" aria-label="Message actions">
        <div className="row msg-sheet-head">
          <h2 className="t-md">Message</h2>
          <button type="button" className="icon-btn" aria-label="Close" onClick={onClose}>
            <Icon name="x" size={20} />
          </button>
        </div>
        {error && (
          <div className="error-bar" role="alert">
            {error}
          </div>
        )}
        <div className="msg-sheet-actions">
          <button
            type="button"
            className="btn msg-sheet-btn"
            onClick={() => { void copy(); }}
            disabled={busy !== null || feedback !== null}
          >
            <Icon name={feedback === "copied" ? "check" : "copy"} size={18} />
            {feedback === "copied" ? "Copied" : busy === "copy" ? "Copying…" : "Copy"}
          </button>
          <button
            type="button"
            className="btn msg-sheet-btn"
            onClick={() => { void makeTask(); }}
            disabled={busy !== null || feedback !== null}
          >
            <Icon name={feedback === "task" ? "check" : "tasks"} size={18} />
            {feedback === "task" ? "Task added" : busy === "task" ? "Adding…" : "Make a task"}
          </button>
        </div>
        <p className="sr-only" role="status" aria-live="polite">
          {feedback === "copied" ? "Message copied." : feedback === "task" ? "Task added." : ""}
        </p>
      </div>
    </>
  );
}
