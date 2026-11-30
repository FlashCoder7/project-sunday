"use client";

// The board (PS-23). Tiles in a fixed order, filled by the worker on a
// schedule. This page only reads: the web roles have no write policy on the
// three board tables, and nothing here polls — Realtime says a box changed and
// we re-read once per burst.

import { useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { isBox, isItem, isSummary, orderBoxes, type Box, type Summary, type Tile } from "./board";
import { Detail, TileCard } from "./Tiles";

export default function BoardPage() {
  const supabase = useMemo(() => createClient(), []);
  const [tiles, setTiles] = useState<Tile[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);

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

      return {
        box,
        items: (items.data ?? []).filter(isItem),
        summary: isSummary(summary.data) ? (summary.data as Summary) : null,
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

  const openTile = tiles.find((t) => t.box.id === openId) ?? null;

  return (
    <div style={{ padding: "var(--space-4) var(--space-5)" }}>
      <div className="section-head">
        <h1 style={{ fontSize: "var(--text-md)", fontWeight: 600 }}>Board</h1>
        <span className="label">Fills itself</span>
      </div>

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
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "var(--space-3)" }}>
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

      {openTile && <Detail tile={openTile} onClose={() => setOpenId(null)} />}
    </div>
  );
}
