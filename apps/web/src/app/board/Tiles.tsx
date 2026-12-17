"use client";

// Tile and detail sheet for the board (PS-23).
//
// Every title here came off the internet: it is rendered as a plain string, so
// React escapes it, and it is never fed to HTML or a markdown renderer. Only an
// https url becomes a link, and the link text is the host rather than the
// headline, so a title cannot disguise where it points.

import { useEffect } from "react";
import {
  freshness,
  hostOf,
  isWatchlist,
  NOT_ADVICE,
  safeHttps,
  shortAge,
  type Item,
  type Tile,
} from "./board";
import { FxDetail, FxTileBody } from "./FxPanels";
import { ratesFromItems } from "./fx";
import { voteOf, type Vote } from "./feedback";
import VoteButtons from "./VoteButtons";

export function TileCard({ tile, onOpen }: { tile: Tile; onOpen: () => void }) {
  const fresh = freshness(tile.box);
  const summary = tile.summary?.summary.trim() ?? "";
  // A summary is the box's own words; before the first summary lands, the
  // newest headline is the most useful thing the tile can show.
  const lead = summary || tile.items[0]?.title || "";
  const fxRates = tile.box.kind === "fx" ? ratesFromItems(tile.items) : null;

  return (
    <button
      className="card tappable"
      onClick={onOpen}
      aria-label={`${tile.box.title} — ${fresh.label}`}
      style={{
        textAlign: "left",
        display: "flex",
        flexDirection: "column",
        gap: "var(--space-2)",
        minHeight: 140,
        padding: "var(--space-3)",
      }}
    >
      <span className="row" style={{ gap: "var(--space-2)", alignItems: "flex-start" }}>
        <span
          style={{
            flex: 1,
            minWidth: 0,
            fontSize: "var(--text-2xs)",
            fontWeight: 600,
            letterSpacing: "0.04em",
            textTransform: "uppercase",
            color: "var(--color-text-muted)",
          }}
        >
          {tile.box.title}
        </span>
        {tile.box.last_error && (
          <span
            title="The last fetch failed"
            aria-label="The last fetch failed"
            style={{
              width: 6,
              height: 6,
              marginTop: 4,
              borderRadius: "50%",
              background: "var(--color-danger)",
              flexShrink: 0,
            }}
          />
        )}
      </span>

      {fxRates ? (
        <FxTileBody rates={fxRates} />
      ) : (
        <span
          style={{
            fontSize: "var(--text-sm)",
            lineHeight: 1.45,
            color: lead ? "var(--color-text)" : "var(--color-text-faint)",
            display: "-webkit-box",
            WebkitLineClamp: 4,
            WebkitBoxOrient: "vertical",
            overflow: "hidden",
          }}
        >
          {lead || "Waiting for the first update"}
        </span>
      )}

      <span className="row" style={{ marginTop: "auto", gap: "var(--space-2)", flexWrap: "wrap" }}>
        <span className="label">{fresh.label}</span>
        {fresh.stale && <span className="chip chip-warning">Stale</span>}
      </span>

      {isWatchlist(tile.box) && (
        <span className="label" style={{ lineHeight: 1.3 }}>
          {NOT_ADVICE}
        </span>
      )}
    </button>
  );
}

export function Detail({
  tile,
  onClose,
  onVote,
  pendingVotes,
  voteError,
}: {
  tile: Tile;
  onClose: () => void;
  onVote: (itemId: string, vote: Vote) => void;
  pendingVotes: Record<string, boolean>;
  voteError: string | null;
}) {
  const fresh = freshness(tile.box);
  const summary = tile.summary?.summary.trim() ?? "";
  const fxRates = tile.box.kind === "fx" ? ratesFromItems(tile.items) : null;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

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
        aria-label={tile.box.title}
        style={{
          width: "100%",
          maxHeight: "88dvh",
          overflowY: "auto",
          background: "var(--color-surface)",
          borderTop: "1px solid var(--color-border)",
          borderTopLeftRadius: "var(--radius-xl)",
          borderTopRightRadius: "var(--radius-xl)",
          boxShadow: "var(--shadow-lg)",
          paddingBottom: "calc(var(--space-6) + var(--safe-area-bottom))",
        }}
      >
        <div
          style={{
            position: "sticky",
            top: 0,
            display: "flex",
            alignItems: "center",
            gap: "var(--space-3)",
            padding: "var(--space-3) var(--space-4)",
            background: "var(--color-surface)",
            borderBottom: "1px solid var(--color-border)",
          }}
        >
          <button
            className="tap"
            onClick={onClose}
            aria-label="Close"
            style={{ color: "var(--color-text-muted)" }}
          >
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: "var(--text-md)", fontWeight: 600 }}>{tile.box.title}</div>
            <div className="label">
              {fresh.label}
              {fresh.stale ? " · stale" : ""}
            </div>
          </div>
        </div>

        <div style={{ padding: "var(--space-4) var(--space-5)" }}>
          {tile.box.last_error && (
            <div
              style={{
                padding: "var(--space-2) var(--space-3)",
                marginBottom: "var(--space-3)",
                borderRadius: "var(--radius-md)",
                background: "var(--color-danger-faint)",
                color: "var(--color-danger)",
                fontSize: "var(--text-sm)",
              }}
            >
              Last fetch failed: {tile.box.last_error}
            </div>
          )}

          {voteError && (
            <div className="error-bar board-vote-error" role="alert">
              {voteError}
            </div>
          )}

          {fxRates ? (
            <FxDetail rates={fxRates} items={tile.items} />
          ) : summary ? (
            <p style={{ fontSize: "var(--text-md)", lineHeight: 1.65, whiteSpace: "pre-wrap" }}>
              {summary}
            </p>
          ) : tile.items.length === 0 ? (
            // Only when there is nothing at all. With items but no summary yet,
            // the source list below is the box's content, not an empty state.
            <p className="faint" style={{ fontSize: "var(--text-sm)", lineHeight: 1.6 }}>
              Waiting for the first update. This box fills itself on a schedule; nothing to do here.
            </p>
          ) : null}

          {!fxRates && tile.items.length > 0 && (
            <>
              <div
                className="label"
                style={{
                  marginTop: "var(--space-5)",
                  textTransform: "uppercase",
                  letterSpacing: "0.06em",
                }}
              >
                Sources
              </div>
              <ul style={{ listStyle: "none", marginTop: "var(--space-1)" }}>
                {tile.items.map((item: Item) => {
                  const href = safeHttps(item.url);
                  return (
                    <li key={item.id} className="board-item-row">
                      <div className="board-item-body">
                        <div style={{ fontSize: "var(--text-sm)", lineHeight: 1.45 }}>{item.title}</div>
                        <div className="label" style={{ marginTop: 3 }}>
                          {item.source}
                          {item.published_at ? ` · ${shortAge(item.published_at)}` : ""}
                          {href && (
                            <>
                              {" · "}
                              <a
                                href={href}
                                target="_blank"
                                rel="noopener noreferrer"
                                style={{ color: "var(--color-primary)" }}
                              >
                                {hostOf(href)}
                              </a>
                            </>
                          )}
                        </div>
                      </div>
                      <VoteButtons
                        title={item.title}
                        vote={voteOf(tile.votes, item.id)}
                        pending={Boolean(pendingVotes[item.id])}
                        onVote={(vote) => onVote(item.id, vote)}
                      />
                    </li>
                  );
                })}
              </ul>
            </>
          )}

          {isWatchlist(tile.box) && (
            <p className="label" style={{ marginTop: "var(--space-4)" }}>
              {NOT_ADVICE}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
