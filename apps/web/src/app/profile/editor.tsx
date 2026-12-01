"use client";

import { useState } from "react";
import { saveProfileContent } from "./actions";
import { PROFILE_MAX_CHARS } from "./limits";

export default function ProfileEditor({ initialContent }: { initialContent: string }) {
  const [content, setContent] = useState(initialContent);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");

  async function handleSave() {
    setSaving(true);
    setMessage("");
    const result = await saveProfileContent(content);
    setSaving(false);
    if (result.success) {
      setMessage("Saved successfully.");
      setTimeout(() => setMessage(""), 3000);
    } else {
      setMessage(`Error: ${result.error}`);
    }
  }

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
          className={`t-xs profile-save-note${message.startsWith("Error") ? " profile-save-note-error" : ""}`}
        >
          {message || `${content.length.toLocaleString()} / ${PROFILE_MAX_CHARS.toLocaleString()} characters`}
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
