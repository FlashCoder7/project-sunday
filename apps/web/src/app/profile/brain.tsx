"use client";

import { useState, useTransition } from "react";
import { retireDirective, type Directive } from "./actions";
import { scopeChip } from "./scopes";
import "./profile.css";

export default function BrainPanel({
  initialDirectives,
  maxDirectives,
  readError = null,
}: {
  initialDirectives: Directive[];
  maxDirectives: number;
  readError?: string | null;
}) {
  const [directives, setDirectives] = useState(initialDirectives);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [isPending, startTransition] = useTransition();

  function handleRetire(id: string) {
    setError("");
    // Optimistic: the row is gone from the list immediately, restored on failure.
    const previous = directives;
    setDirectives((d) => d.filter((x) => x.id !== id));
    setConfirming(null);
    startTransition(async () => {
      const result = await retireDirective(id);
      if (!result.success) {
        setDirectives(previous);
        setError(result.error ?? "Could not retire that rule.");
      }
    });
  }

  const chars = directives.reduce((n, d) => n + d.directive.length, 0);

  return (
    <div className="col gap-4">
      <div className="rules-head">
        <h2 className="rules-title">Learned rules</h2>
        <span className="rules-count nums">
          {readError
            ? "Unavailable"
            : `${directives.length}/${maxDirectives} · ${chars.toLocaleString()} chars`}
        </span>
      </div>

      <p className="t-sm muted">
        Rules Sunday has been taught about how to work with you. These are added
        to every request, so they cost budget — retire anything that has stopped
        being true.
      </p>

      {error && (
        <p className="error-bar" role="alert">
          {error}
        </p>
      )}

      {readError ? (
        <p className="error-bar" role="alert">{readError}</p>
      ) : directives.length === 0 ? (
        <div className="rules-empty">
          <p className="t-sm muted">Nothing learned yet.</p>
          <p className="t-xs faint rules-empty-hint">
            Tell Sunday how you want something done — &ldquo;keep answers
            shorter&rdquo;, &ldquo;always show code first&rdquo; — and approve
            the rule when it asks.
          </p>
        </div>
      ) : (
        <ul className="rules-list">
          {directives.map((d) => (
            <li key={d.id} className="rules-item">
              <p className="rules-text">{d.directive}</p>

              <div className="rules-meta">
                <span className={`chip ${scopeChip(d.scope)}`}>{d.scope}</span>
                <span className="rules-source">
                  {d.source === "inferred" ? "inferred" : "you asked"}
                </span>
                <span className="rules-weight nums">weight {d.weight}</span>

                <span className="rules-actions">
                  {confirming === d.id ? (
                    <>
                      <button
                        type="button"
                        onClick={() => handleRetire(d.id)}
                        disabled={isPending}
                        className="link-btn rule-action rule-retire"
                      >
                        Retire
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirming(null)}
                        className="link-btn rule-action rule-cancel"
                      >
                        Cancel
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirming(d.id)}
                      className="link-btn rule-action rule-cancel"
                    >
                      Retire
                    </button>
                  )}
                </span>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
