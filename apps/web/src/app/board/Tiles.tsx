"use client";

// Tile and detail sheet for the board (PS-23).
//
// Every title here came off the internet: it is rendered as a plain string, so
// React escapes it, and it is never fed to HTML or a markdown renderer. Only an
// https url becomes a link, and the link text is the host rather than the
// headline, so a title cannot disguise where it points.

import { useEffect } from "react";
import Icon from "../components/Icon";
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
import { fxRatesAge, ratesFromItems } from "./fx";
import { voteOf, type Vote } from "./feedback";
import VoteButtons from "./VoteButtons";

export function TileCard({ tile, onOpen }: { tile: Tile; onOpen: () => void }) {
  const fresh = freshness(tile.box);
  const summary = tile.summary?.summary.trim() ?? "";
  // A summary is the box's own words; before the first summary lands, the
  // newest headline is the most useful thing the tile can show.
  const lead = summary || tile.items[0]?.title || "";
  const fxRates = tile.box.kind === "fx" ? ratesFromItems(tile.items) : null;
  const fxAge = fxRates ? fxRatesAge(tile.items) : null;
  // FX has its own 24-hour rule from the stored rate timestamp, so it drives
  // the stale chip too instead of letting the box's stale_after_minutes differ.
  const stale = fxAge ? fxAge.stale : fresh.stale;

  return (
    <button
      type="button"
      className="card tappable board-tile"
      onClick={onOpen}
      aria-label={`${tile.box.title} — ${fresh.label}${fxAge?.asOf ? `, ${fxAge.asOf}` : ""}${stale ? ", stale" : ""}`}
    >
      <span className="row board-tile-head">
        <span className="board-tile-title">{tile.box.title}</span>
        {tile.box.last_error && (
          <span
            title="The last fetch failed"
            aria-label="The last fetch failed"
            role="img"
            className="board-tile-dot"
          />
        )}
      </span>

      {fxRates && fxAge ? (
        <FxTileBody rates={fxRates} age={fxAge} />
      ) : (
        <span className={`board-tile-lead${lead ? "" : " board-tile-lead-empty"}`}>
          {lead || "Waiting for the first update"}
        </span>
      )}

      <span className="row board-tile-foot">
        <span className="label">{fresh.label}</span>
        {stale && <span className="chip chip-warning">Stale</span>}
      </span>

      {isWatchlist(tile.box) && (
        <span className="label board-tile-note">{NOT_ADVICE}</span>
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
  const fxAge = fxRates ? fxRatesAge(tile.items) : null;
  const stale = fxAge ? fxAge.stale : fresh.stale;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="scrim board-detail-scrim">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={tile.box.title}
        className="board-detail"
      >
        <div className="board-detail-head">
          <button
            type="button"
            className="icon-btn"
            onClick={onClose}
            aria-label="Close"
          >
            <Icon name="x" size={18} />
          </button>
          <div className="board-detail-title-wrap">
            <div className="board-detail-title">{tile.box.title}</div>
            <div className="label">
              {fresh.label}
              {stale ? " · stale" : ""}
            </div>
          </div>
        </div>

        <div className="board-detail-body">
          {tile.box.last_error && (
            <div className="error-bar board-detail-error" role="alert">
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
            <p className="board-summary">{summary}</p>
          ) : tile.items.length === 0 ? (
            // Only when there is nothing at all. With items but no summary yet,
            // the source list below is the box's content, not an empty state.
            <p className="faint board-detail-empty">
              Waiting for the first update. This box fills itself on a schedule; nothing to do here.
            </p>
          ) : null}

          {!fxRates && tile.items.length > 0 && (
            <>
              <div className="label board-sources-label">Sources</div>
              <ul className="board-sources">
                {tile.items.map((item: Item) => {
                  const href = safeHttps(item.url);
                  return (
                    <li key={item.id} className="board-item-row">
                      <div className="board-item-body">
                        <div className="board-source-title">{item.title}</div>
                        <div className="label board-source-meta">
                          {item.source}
                          {item.published_at ? ` · ${shortAge(item.published_at)}` : ""}
                          {href && (
                            <>
                              {" · "}
                              <a
                                href={href}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="board-source-link"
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
            <p className="label board-detail-watch">{NOT_ADVICE}</p>
          )}
        </div>
      </div>
    </div>
  );
}
