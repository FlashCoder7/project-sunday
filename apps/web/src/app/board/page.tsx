"use client";

// The board (PS-23). Tiles in a fixed order, filled by the worker on a
// schedule. This page only reads: the web roles have no write policy on the
// three board tables, and nothing here polls — Realtime says a box changed and
// we re-read once per burst.

import { useEffect, useMemo, useRef, useState, type TouchEvent } from "react";
import { createClient } from "@/lib/supabase/client";
import Icon from "../components/Icon";
import { isBox, isItem, isSummary, orderBoxes, type Box, type Summary, type Tile } from "./board";
import { PULL_LABEL, pullDistance, pullPhase } from "./pull";
import { toggleVote, voteOf, votesFromRows, withVote, type Vote, type VoteMap } from "./feedback";
import { Detail, TileCard } from "./Tiles";
import "./board.css";

export default function BoardPage() {
  const supabase = useMemo(() => createClient(), []);
  const [tiles, setTiles] = useState<Tile[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  // PS-59: pull to refresh. The load function lives inside the effect below, so
  // a ref is how the pull gesture (and the header button) calls the same read.
  const [refreshing, setRefreshing] = useState(false);
  const [pull, setPull] = useState(0);
  const loadRef = useRef<() => Promise<void>>(async () => {});
  const refreshingRef = useRef(false);
  const pullStart = useRef<number | null>(null);
  const pullRef = useRef(0);
  const [pendingVotes, setPendingVotes] = useState<Record<string, boolean>>({});
  const [voteError, setVoteError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const readTile = async (box: Box): Promise<Tile> => {
      const [items, summary] = await Promise.all([
        supabase
          .from("board_items")
          .select("id,source,title,url,published_at,fetched_at,payload")
          .eq("box_id", box.id)
          .order("published_at", { ascending: false, nullsFirst: false })
          // The currency box needs all of its rows to build the table; the rest show five.
          .limit(box.kind === "fx" ? 30 : 5),
        supabase
          .from("board_summaries")
          .select("summary,generated_at")
          .eq("box_id", box.id)
          .maybeSingle(),
      ]);

      const itemRows = (items.data ?? []).filter(isItem);
      let votes: VoteMap = {};
      if (itemRows.length > 0) {
        const { data: feedback } = await supabase
          .from("board_item_feedback")
          .select("item_id,vote")
          .in("item_id", itemRows.map((item) => item.id));
        votes = votesFromRows(feedback);
      }

      return {
        box,
        items: itemRows,
        summary: isSummary(summary.data) ? (summary.data as Summary) : null,
        votes,
      };
    };

    const load = async () => {
      const { data, error: boxErr } = await supabase
        .from("board_boxes")
        .select("id,slug,title,kind,sort_order,enabled,stale_after_minutes,last_fetched_at,last_error")
        .eq("enabled", true)
        .order("sort_order");

      if (cancelled) return;
      if (boxErr) {
        setError(boxErr.message);
        setLoading(false);
        return;
      }

      const boxes = orderBoxes((data ?? []).filter(isBox));
      const next = await Promise.all(boxes.map(readTile));
      if (cancelled) return;

      setTiles(next);
      setError(null);
      setLoading(false);
    };

    loadRef.current = load;

    // The worker writes a batch of items at once, so one change arrives as
    // several events; a single re-read after the burst is enough.
    const schedule = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        void load();
      }, 1200);
    };

    void (async () => {
      await load();
    })();

    const channel = supabase
      .channel("board-realtime")
      .on("postgres_changes", { event: "*", schema: "public", table: "board_items" }, schedule)
      .on("postgres_changes", { event: "*", schema: "public", table: "board_summaries" }, schedule)
      .on("postgres_changes", { event: "*", schema: "public", table: "board_boxes" }, schedule)
      .subscribe();

    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
      void supabase.removeChannel(channel);
    };
  }, [supabase]);

  const refresh = async () => {
    if (refreshingRef.current) return;
    refreshingRef.current = true;
    setRefreshing(true);
    try {
      await loadRef.current();
    } finally {
      refreshingRef.current = false;
      setRefreshing(false);
    }
  };

  const setPullDistance = (d: number) => {
    pullRef.current = d;
    setPull(d);
  };

  const onTouchStart = (e: TouchEvent<HTMLDivElement>) => {
    if (openId !== null || refreshing || window.scrollY > 0) {
      pullStart.current = null;
      return;
    }
    pullStart.current = e.touches[0]?.clientY ?? null;
  };

  const onTouchMove = (e: TouchEvent<HTMLDivElement>) => {
    if (pullStart.current === null) return;
    if (openId !== null) {
      pullStart.current = null;
      setPullDistance(0);
      return;
    }
    const y = e.touches[0]?.clientY;
    if (y === undefined) return;
    if (window.scrollY > 0) {
      pullStart.current = null;
      setPullDistance(0);
      return;
    }
    const d = pullDistance(y - pullStart.current, true);
    if (d !== pullRef.current) setPullDistance(d);
  };

  const endPull = () => {
    if (pullStart.current === null) return;
    const d = pullRef.current;
    pullStart.current = null;
    setPullDistance(0);
    if (openId === null && pullPhase(d, false) === "ready") void refresh();
  };

  const cancelPull = () => {
    pullStart.current = null;
    setPullDistance(0);
  };

  const phase = pullPhase(pull, refreshing);

  const handleVote = async (boxId: string, itemId: string, tapped: Vote) => {
    if (pendingVotes[itemId]) return;
    const tile = tiles.find((t) => t.box.id === boxId);
    if (!tile || !tile.items.some((item) => item.id === itemId)) return;

    const previous = voteOf(tile.votes, itemId);
    const next = toggleVote(tile.votes, itemId, tapped)[itemId] ?? null;
    setVoteError(null);
    setPendingVotes((p) => ({ ...p, [itemId]: true }));
    setTiles((prev) =>
      prev.map((t) => (t.box.id === boxId ? { ...t, votes: withVote(t.votes, itemId, next) } : t)),
    );

    try {
      const { data, error: userError } = await supabase.auth.getUser();
      if (userError || !data.user) throw new Error("not signed in");
      if (next === null) {
        const { error: deleteError } = await supabase
          .from("board_item_feedback")
          .delete()
          .eq("user_id", data.user.id)
          .eq("item_id", itemId);
        if (deleteError) throw deleteError;
      } else {
        const { error: saveError } = await supabase
          .from("board_item_feedback")
          .upsert({ user_id: data.user.id, item_id: itemId, vote: next }, { onConflict: "user_id,item_id" });
        if (saveError) throw saveError;
      }
    } catch {
      setTiles((prev) =>
        prev.map((t) => (t.box.id === boxId ? { ...t, votes: withVote(t.votes, itemId, previous) } : t)),
      );
      setVoteError("Could not save your vote. Your vote was put back.");
    } finally {
      setPendingVotes((p) => {
        const rest = { ...p };
        delete rest[itemId];
        return rest;
      });
    }
  };

  const closeDetail = () => {
    setOpenId(null);
    setVoteError(null);
  };

  const openTile = tiles.find((t) => t.box.id === openId) ?? null;

  return (
    <div
      className="board-page"
      onTouchStart={onTouchStart}
      onTouchMove={onTouchMove}
      onTouchEnd={endPull}
      onTouchCancel={cancelPull}
    >
      <div className="section-head">
        <h1 style={{ fontSize: "var(--text-md)", fontWeight: 600 }}>Board</h1>
        <div className="board-head-right">
          <span className="label">Fills itself</span>
          <button
            type="button"
            className="icon-btn"
            aria-label="Refresh board"
            onClick={() => { void refresh(); }}
            disabled={refreshing}
          >
            <Icon name="refresh" size={18} />
          </button>
        </div>
      </div>

      {phase !== "idle" && (
        <div className="board-pull" data-phase={phase} role="status" aria-live="polite">
          {phase === "refreshing" && <span className="board-pull-spin" aria-hidden="true" />}
          <span>{PULL_LABEL[phase]}</span>
        </div>
      )}

      {error && (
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
          Could not read the board: {error}
        </div>
      )}

      {loading && tiles.length === 0 ? (
        <div
          role="status"
          aria-label="Loading the board"
          aria-busy="true"
          style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "var(--space-3)" }}
        >
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="skeleton" style={{ height: 140 }} />
          ))}
        </div>
      ) : (
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "var(--space-3)" }}>
          {tiles.map((tile) => (
            <TileCard key={tile.box.id} tile={tile} onOpen={() => setOpenId(tile.box.id)} />
          ))}
        </div>
      )}

      {!loading && tiles.length === 0 && !error && (
        <p
          className="faint"
          style={{ fontSize: "var(--text-sm)", textAlign: "center", paddingTop: "var(--space-8)" }}
        >
          No boxes are set up yet.
        </p>
      )}

      {openTile && (
        <Detail
          tile={openTile}
          onClose={closeDetail}
          onVote={(itemId, vote) => { void handleVote(openTile.box.id, itemId, vote); }}
          pendingVotes={pendingVotes}
          voteError={voteError}
        />
      )}
    </div>
  );
}
