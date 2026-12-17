"use client";

import { useState } from "react";
import { saveProfileContent } from "./actions";
import { PROFILE_MAX_CHARS } from "./limits";

type SaveState =
  | { kind: "idle" }
  | { kind: "saved" }
  | { kind: "error"; message: string };

export default function ProfileEditor({ initialContent }: { initialContent: string }) {
  const [content, setContent] = useState(initialContent);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<SaveState>({ kind: "idle" });

  async function handleSave() {
    setSaving(true);
    setStatus({ kind: "idle" });
    const result = await saveProfileContent(content);
    setSaving(false);
    if (result.success) {
      setStatus({ kind: "saved" });
      setTimeout(
        () => setStatus((current) => (current.kind === "saved" ? { kind: "idle" } : current)),
        3000,
      );
    } else {
      setStatus({
        kind: "error",
        message: result.error ?? "Could not save the profile.",
      });
    }
  }

  const error = status.kind === "error" ? status.message : null;
  const note = error
    ? `Error: ${error}`
    : status.kind === "saved"
      ? "Saved successfully."
      : `${content.length.toLocaleString()} / ${PROFILE_MAX_CHARS.toLocaleString()} characters`;

  return (
    <div className="col gap-4">
      <textarea
        value={content}
        onChange={(e) => setContent(e.target.value)}
        aria-label="Profile facts"
        className="field profile-textarea"
      />
      <div className="profile-save-row">
        <span
          className={`t-xs profile-save-note${error ? " profile-save-note-error" : ""}`}
          role={error ? "alert" : undefined}
        >
          {note}
        </span>
        <button
          type="button"
          onClick={() => void handleSave()}
          disabled={saving || content.length > PROFILE_MAX_CHARS}
          className="btn btn-primary"
        >
          {saving ? "Saving…" : "Save Profile"}
        </button>
      </div>
    </div>
  );
}
