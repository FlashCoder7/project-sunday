"use client";

// The thread sheet (PS-8): a bottom drawer at 390 px listing the active
// threads, with new / rename / pin / archive / delete.
//
// It holds no data of its own beyond which row's actions are open and what a
// rename currently reads. Every write goes through the callbacks, which own the
// Supabase calls and the error text, so this file stays presentational.

import { useEffect, useState } from "react";
import Icon from "../components/Icon";
import {
  THREAD_CAP,
  formatRelative,
  partition,
  plainSnippet,
  type Thread,
  type ThreadHit,
} from "./threads";

type Props = {
  threads: Thread[];
  activeId: string | null;
  error: string | null;
  busy: boolean;
  searchQuery: string;
  searchHits: ThreadHit[];
  searching: boolean;
  searchError: string | null;
  onSearchChange: (query: string) => void;
  onSelectHit: (hit: ThreadHit) => void;
  onClose: () => void;
  onSelect: (id: string) => void;
  onNew: () => void;
  onRename: (id: string, title: string) => void;
  onTogglePin: (t: Thread) => void;
  onArchive: (t: Thread) => void;
  onDelete: (t: Thread) => void;
  onReopen: (t: Thread) => void;
};

const ACTION = {
  padding: "var(--space-1) var(--space-3)",
  fontSize: "var(--text-xs)",
} as const;

function PinGlyph() {
  return (
    <svg
      width="12"
      height="12"
      viewBox="0 0 24 24"
      fill="none"
      stroke="var(--color-primary)"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      style={{ flexShrink: 0 }}
    >
      <line x1="12" y1="17" x2="12" y2="22" />
      <path d="M5 17h14l-1.6-4.3a2 2 0 0 1 .1-1.6l1.1-2.1a1 1 0 0 0-.9-1.5H6.3a1 1 0 0 0-.9 1.5l1.1 2.1a2 2 0 0 1 .1 1.6z" />
    </svg>
  );
}

export default function ThreadSheet(props: Props) {
  const {
    threads,
    activeId,
    error,
    busy,
    searchQuery,
    searchHits,
    searching,
    searchError,
    onSearchChange,
    onSelectHit,
    onClose,
    onSelect,
    onNew,
    onRename,
    onTogglePin,
    onArchive,
    onDelete,
    onReopen,
  } = props;

  const { active, archived } = partition(threads);
  // A search replaces the list rather than sitting above it: with the sheet at
  // 82dvh, two lists would put half the results below the fold.
  const query = searchQuery.trim();
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");

  // Escape closes the sheet. No backdrop click: a full-screen click target
  // behind a dialog is the usual way to lose a half-typed rename.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const startRename = (t: Thread) => {
    setOpenMenuId(null);
    setRenamingId(t.id);
    setRenameValue(t.title);
  };

  const commitRename = () => {
    const id = renamingId;
    // The column is char_length(title) BETWEEN 1 AND 120, so an empty box is a
    // rejected write rather than a cleared title.
    const title = renameValue.trim().slice(0, 120);
    setRenamingId(null);
    if (!id || !title) return;
    const current = threads.find((t) => t.id === id);
    if (current && current.title !== title) onRename(id, title);
  };

  const row = (t: Thread, isActive: boolean) => {
    const renaming = renamingId === t.id;
    const menuOpen = openMenuId === t.id;

    return (
      <div key={t.id} style={{ borderTop: "1px solid var(--color-border)" }}>
        <div className="row" style={{ gap: "var(--space-2)", padding: "var(--space-2) var(--space-4)" }}>
          {renaming ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                commitRename();
              }}
              style={{ flex: 1, minWidth: 0, display: "flex", gap: "var(--space-2)", padding: "var(--space-1) 0" }}
            >
              <input
                className="field"
                value={renameValue}
                onChange={(e) => setRenameValue(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") setRenamingId(null);
                }}
                maxLength={120}
                autoFocus
                aria-label="Thread title"
                style={{ fontSize: "var(--text-md)", padding: "var(--space-1) var(--space-2)" }}
              />
              <button type="submit" className="btn btn-primary" style={ACTION}>
                Save
              </button>
            </form>
          ) : (
            <button
              className="tappable"
              onClick={() => onSelect(t.id)}
              style={{
                flex: 1,
                minWidth: 0,
                textAlign: "left",
                padding: "var(--space-2) 0",
                borderRadius: "var(--radius-sm)",
              }}
            >
              <span className="row" style={{ gap: "var(--space-2)", minWidth: 0 }}>
                <span
                  style={{
                    fontSize: "var(--text-md)",
                    fontWeight: isActive ? 500 : 400,
                    color: isActive ? "var(--color-primary)" : "var(--color-text)",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                  }}
                >
                  {t.title}
                </span>
                {t.pinned && <PinGlyph />}
              </span>
              <span className="label" style={{ display: "block", marginTop: 2 }}>
                {/* The thread's own status, not "is this the open one" — those
                    differ for the other two active threads. */}
                {t.status === "active" ? "Active" : "Archived"} · {formatRelative(t.last_active_at)}
              </span>
            </button>
          )}

          {!renaming && (
            <button
              className="tap"
              aria-label={`Actions for ${t.title}`}
              aria-expanded={menuOpen}
              onClick={() => setOpenMenuId(menuOpen ? null : t.id)}
              style={{ color: "var(--color-text-muted)" }}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <circle cx="5" cy="12" r="1.6" />
                <circle cx="12" cy="12" r="1.6" />
                <circle cx="19" cy="12" r="1.6" />
              </svg>
            </button>
          )}
        </div>

        {menuOpen && !renaming && (
          <div
            className="row"
            style={{ flexWrap: "wrap", gap: "var(--space-2)", padding: "0 var(--space-4) var(--space-3)" }}
          >
            <button className="btn" style={ACTION} onClick={() => startRename(t)}>
              Rename
            </button>
            <button
              className="btn"
              style={ACTION}
              onClick={() => {
                setOpenMenuId(null);
                onTogglePin(t);
              }}
            >
              {t.pinned ? "Unpin" : "Pin"}
            </button>
            {isActive ? (
              <button
                className="btn"
                style={ACTION}
                onClick={() => {
                  setOpenMenuId(null);
                  onArchive(t);
                }}
              >
                Archive
              </button>
            ) : (
              <button
                className="btn"
                style={ACTION}
                onClick={() => {
                  setOpenMenuId(null);
                  onReopen(t);
                }}
              >
                Reopen
              </button>
            )}
            <button
              className="btn"
              style={{ ...ACTION, color: "var(--color-danger)" }}
              onClick={() => {
                setOpenMenuId(null);
                onDelete(t);
              }}
            >
              Delete
            </button>
          </div>
        )}
      </div>
    );
  };

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 100,
        background: "rgba(0, 0, 0, 0.5)",
        display: "flex",
        alignItems: "flex-end",
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Chat threads"
        style={{
          width: "100%",
          maxHeight: "82dvh",
          overflowY: "auto",
          background: "var(--color-surface)",
          borderTop: "1px solid var(--color-border)",
          borderTopLeftRadius: "var(--radius-xl)",
          borderTopRightRadius: "var(--radius-xl)",
          boxShadow: "var(--shadow-lg)",
          paddingBottom: "calc(var(--space-4) + var(--safe-area-bottom))",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "flex-start",
            justifyContent: "space-between",
            gap: "var(--space-3)",
            padding: "var(--space-4) var(--space-4) var(--space-2)",
          }}
        >
          <div>
            <div style={{ fontSize: "var(--text-md)", fontWeight: 600 }}>Threads</div>
            <div className="label" style={{ marginTop: 2 }}>
              {active.length} of {THREAD_CAP} active
            </div>
          </div>
          <button
            className="tap"
            onClick={onClose}
            aria-label="Close threads"
            style={{ color: "var(--color-text-muted)" }}
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              aria-hidden="true"
            >
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>

        <div className="thread-search">
          <Icon name="search" size={16} />
          <input
            className="field thread-search-input"
            type="search"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search threads and messages"
            aria-label="Search threads and messages"
            autoComplete="off"
            spellCheck={false}
          />
          {searchQuery !== "" && (
            <button className="icon-btn" onClick={() => onSearchChange("")} aria-label="Clear search">
              <Icon name="x" size={16} />
            </button>
          )}
        </div>

        {/* Hidden while a query is present, so the results start right under
            the box that produced them rather than below a teal button. */}
        {!query && (
          <div style={{ padding: "0 var(--space-4) var(--space-3)" }}>
            <button className="btn btn-primary" style={{ width: "100%" }} onClick={onNew} disabled={busy}>
              {busy ? "Working…" : "New thread"}
            </button>
          </div>
        )}

        {error && (
          <div
            style={{
              margin: "0 var(--space-4) var(--space-3)",
              padding: "var(--space-2) var(--space-3)",
              background: "var(--color-danger-faint)",
              color: "var(--color-danger)",
              borderRadius: "var(--radius-md)",
              fontSize: "var(--text-sm)",
            }}
          >
            {error}
          </div>
        )}

        {query ? (
          <div aria-label="Search results">
            {searching && searchHits.length === 0 && (
              <p className="thread-note faint" role="status">Searching…</p>
            )}

            {searchError && (
              <div className="error-bar thread-note" role="alert">
                {searchError}
              </div>
            )}

            {!searching && !searchError && searchHits.length === 0 && (
              <p className="thread-note faint">No thread matches “{query}”.</p>
            )}

            {searchHits.map((hit) => (
              <button
                key={hit.thread_id}
                className="thread-hit tappable"
                onClick={() => onSelectHit(hit)}
                title={hit.status === "active" ? `Open ${hit.title}` : `Reopen ${hit.title}`}
              >
                <span className="thread-hit-top">
                  <span className="thread-hit-title">{hit.title}</span>
                  <span className={`chip ${hit.status === "active" ? "chip-primary" : ""}`}>
                    {hit.status === "active" ? "Active" : "Archived"}
                  </span>
                </span>
                <span className="thread-hit-snippet">
                  {plainSnippet(hit.snippet, hit.title)}
                </span>
                <span className="label">
                  {hit.status === "active" ? "Tap to open" : "Tap to reopen"} ·{" "}
                  {formatRelative(hit.last_active_at)}
                </span>
              </button>
            ))}
          </div>
        ) : (
          <>
            {active.map((t) => row(t, t.id === activeId))}

            {archived.length > 0 && (
              <>
                <div
                  className="label"
                  style={{
                    padding: "var(--space-4) var(--space-4) var(--space-1)",
                    textTransform: "uppercase",
                    letterSpacing: "0.06em",
                  }}
                >
                  Archived
                </div>
                {archived.map((t) => row(t, false))}
              </>
            )}

            {active.length === 0 && archived.length === 0 && (
              <div
                className="faint"
                style={{ padding: "var(--space-4)", fontSize: "var(--text-sm)", textAlign: "center" }}
              >
                No threads yet.
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
