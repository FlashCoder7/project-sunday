"use client";

// PS-72: show the error text behind a failed run as plain text, cut to 300
// characters with a real 44px tap target to read the rest. Never rich text.

import { useState } from "react";
import { cutText, ERROR_CLAMP } from "./cut";
import "./error-clamp.css";

export default function ErrorText({
  text,
  limit = ERROR_CLAMP,
}: {
  text: string | null | undefined;
  limit?: number;
}) {
  const [open, setOpen] = useState(false);
  if (!text) return null;

  const cut = cutText(text, limit);
  return (
    <div>
      <pre className="error-clamp">{open ? text : cut.text}</pre>
      {cut.clipped && (
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          className="link-btn error-clamp-toggle"
        >
          {open ? "Show less" : `Show all ${cut.length.toLocaleString()} characters`}
        </button>
      )}
    </div>
  );
}
