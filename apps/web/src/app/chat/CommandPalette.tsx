"use client";

// Command palette (PS-24, design: docs/design/ui.md:33). Ctrl/Cmd-K on a
// desktop, a button in the chat header on a phone.
//
// It is rendered only while open, so every open starts clean and there is no
// state to reset. One input ranks commands and threads locally, and asks the
// same search_threads function the thread sheet uses for the archive, so
// archived threads arrive with their snippet and reopen through the existing
// LRU confirm rather than a second code path.

import { useEffect, useMemo, useRef, useState } from "react";

import Icon, { type IconName } from "../components/Icon";
import { rank, step } from "./palette";
import type { Thread, ThreadHit } from "./threads";

type Entry = {
  key: string;
  label: string;
  hint?: string;
  icon: IconName;
  run: () => void;
};

type Props = {
  threads: Thread[];
  activeThreadId: string | null;
  onNewThread: () => void;
  onSelectThread: (id: string) => void;
  onSearch: (query: string) => Promise<ThreadHit[]>;
  onOpenHit: (hit: ThreadHit) => void;
  onClose: () => void;
};

const MIN_QUERY = 2;

export default function Palette({
  threads,
  activeThreadId,
  onNewThread,
  onSelectThread,
  onSearch,
  onOpenHit,
  onClose,
}: Props) {
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const [hits, setHits] = useState<ThreadHit[]>([]);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const seq = useRef(0);

  // Held in a ref so a parent that re-creates the function does not restart the
  // debounce on every render.
  const searchRef = useRef(onSearch);
  useEffect(() => {
    searchRef.current = onSearch;
  }, [onSearch]);

  const q = query.trim();

  useEffect(() => {
    if (q.length < MIN_QUERY) return;
    seq.current += 1;
    const mine = seq.current;

    const timer = setTimeout(() => {
      setSearching(true);
      void (async () => {
        try {
          const found = await searchRef.current(q);
          if (mine !== seq.current) return;
          setHits(found);
          setError(null);
        } catch (e) {
          if (mine !== seq.current) return;
          setHits([]);
          setError(e instanceof Error ? e.message : "Search failed.");
        } finally {
          if (mine === seq.current) setSearching(false);
        }
      })();
    }, 250);

    return () => clearTimeout(timer);
  }, [q]);

  const entries: Entry[] = useMemo(() => {
    const base: Entry[] = [
      {
        key: "new",
        label: "New thread",
        hint: "start a clean thread",
        icon: "plus",
        run: onNewThread,
      },
      {
        key: "board",
        label: "Open Board",
        hint: "every box at a glance",
        icon: "board",
        run: () => window.location.assign("/board"),
      },
      ...threads.map((t) => ({
        key: `thread:${t.id}`,
        label: t.title,
        hint: t.status === "archived" ? "archived" : t.id === activeThreadId ? "open now" : "switch thread",
        icon: "chat" as IconName,
        run: () => onSelectThread(t.id),
      })),
      // A thread that is both in the list and in the search results would appear
      // twice; the list row already switches to it.
      ...(q.length >= MIN_QUERY
        ? hits
            .filter((h) => !threads.some((t) => t.id === h.thread_id))
            .map((h) => ({
              key: `hit:${h.thread_id}`,
              label: h.title,
              hint: "in the archive · reopen",
              icon: "archive" as IconName,
              run: () => onOpenHit(h),
            }))
        : []),
    ];
    return q ? rank(base, (e) => e.label, q) : base;
  }, [threads, hits, q, activeThreadId, onNewThread, onSelectThread, onOpenHit]);

  const active = entries.length === 0 ? -1 : Math.min(index, entries.length - 1);

  // Keep the highlighted row in view without touching React state.
  useEffect(() => {
    const row = listRef.current?.querySelector<HTMLElement>('[aria-selected="true"]');
    row?.scrollIntoView({ block: "nearest" });
  }, [active, entries.length]);

  const choose = (entry: Entry | undefined) => {
    if (!entry) return;
    entry.run();
    onClose();
  };

  return (
    <div className="palette-scrim" onClick={onClose}>
      <div
        className="palette"
        role="dialog"
        aria-modal="true"
        aria-label="Commands"
        onClick={(e) => e.stopPropagation()}
      >
        <input
          className="palette-input"
          autoFocus
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setIndex(0);
          }}
          placeholder="Search commands and threads…"
          aria-label="Search commands, threads and the archive"
          aria-controls="palette-list"
          aria-activedescendant={active >= 0 ? `palette-${active}` : undefined}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setIndex(step(active < 0 ? -1 : active, entries.length, 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setIndex(step(active < 0 ? 0 : active, entries.length, -1));
            } else if (e.key === "Enter") {
              e.preventDefault();
              choose(entries[active]);
            } else if (e.key === "Escape") {
              e.preventDefault();
              onClose();
            }
          }}
        />

        <div className="palette-list" id="palette-list" role="listbox" ref={listRef}>
          {error && (
            <p className="palette-empty" role="alert">
              {error}
            </p>
          )}
          {!error && entries.length === 0 && (
            <p className="palette-empty">
              {q.length >= MIN_QUERY && searching ? "Searching the archive…" : "Nothing matches that."}
            </p>
          )}
          {!error &&
            entries.map((entry, i) => (
              <div
                key={entry.key}
                id={`palette-${i}`}
                role="option"
                aria-selected={i === active}
                className="palette-item"
                onMouseEnter={() => setIndex(i)}
                onClick={() => choose(entry)}
              >
                <Icon name={entry.icon} size={18} />
                <span className="palette-label">{entry.label}</span>
                {entry.hint && <span className="palette-hint-text muted">{entry.hint}</span>}
              </div>
            ))}
        </div>

        <p className="palette-foot">
          <span>↑↓ to move, Enter to run, Esc to close</span>
          <span className="nums">⌘K</span>
        </p>
      </div>
    </div>
  );
}
