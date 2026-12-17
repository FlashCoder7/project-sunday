"use client";

import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import Link from "next/link";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { createClient } from "@/lib/supabase/client";
import { MAX_MESSAGES_LOADED } from "@/lib/constants";
import Icon, { type IconName } from "../components/Icon";
import ApprovalCard from "../components/ApprovalCard";
import { isAction, type Action } from "@/lib/approvals";
import DriftPrompt from "./DriftPrompt";
import CommandPalette from "./CommandPalette";
import ThreadSheet from "./ThreadSheet";
import { LiveSteps, StepChip, useLiveSteps } from "./LiveSteps";
import VoiceButton from "./VoiceButton";
import ThinkingChip from "./ThinkingChip";
import { withThinkingPrefix, type ThinkingLevel } from "./thinking";
import { ChatSkeleton } from "./ChatSkeleton";
import MessageSheet from "./MessageSheet";
import { isNearBottom, nextPill } from "./scroll";
import "./chat.css";
import { topicDrift } from "./drift";
import {
  FAILED_REPLY_TEXT,
  SLOW_REPLY_MS,
  SLOW_REPLY_TEXT,
  TRACES_HREF,
  showFailedReply,
  showSlowReply,
} from "./reply";
import {
  defaultThread,
  isThread,
  isThreadHit,
  partition,
  threadErrorMessage,
  type Thread,
  type ThreadHit,
} from "./threads";

type Message = {
  id: string;
  role: "user" | "assistant";
  content: string;
  model_used: string | null;
  created_at: string;
  thread_id?: string | null;
};

function isMessage(x: unknown): x is Message {
  if (!x || typeof x !== "object") return false;
  const o = x as Record<string, unknown>;
  return (
    typeof o.id === "string" &&
    (o.role === "user" || o.role === "assistant") &&
    typeof o.content === "string" &&
    (o.model_used === null || typeof o.model_used === "string") &&
    (o.thread_id === undefined || o.thread_id === null || typeof o.thread_id === "string") &&
    typeof o.created_at === "string"
  );
}

// Stable empty list: an inline `[]` in the derived messages below would give
// the timeline memo a new dependency on every render.
const EMPTY_MESSAGES: Message[] = [];

/* ── Timestamp formatter ────────────────────────────────── */
function formatTime(iso: string): string {
  try {
    const d = new Date(iso);
    return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  } catch {
    return "";
  }
}

/* ── Sunday is working ─────────────────────────────────── */
function Typing() {
  return (
    <div className="msg msg-assistant" role="status" aria-label="Sunday is thinking">
      <span className="typing" aria-hidden="true"><i /><i /><i /></span>
    </div>
  );
}

/* ── Message ───────────────────────────────────────────────
   You: a bubble on the right. Sunday: plain text, full width. The time is always
   visible under the message (it used to hide behind an invisible tap). */
function MessageRow({ msg, onOpenActions }: { msg: Message; onOpenActions: () => void }) {
  const isUser = msg.role === "user";
  const model = !isUser && msg.model_used && msg.model_used !== "system" ? ` · ${msg.model_used}` : "";
  const preview = msg.content.replace(/\s+/g, " ").trim().slice(0, 40);
  // PS-59: tapping the message opens Copy / Make a task. Links still open,
  // and selecting text does not count as a tap.
  const onTap = (e: MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    if (target.closest("a, button")) return;
    if (window.getSelection()?.toString()) return;
    onOpenActions();
  };
  return (
    <div className={`msg ${isUser ? "msg-user" : "msg-assistant"}`} onClick={onTap}>
      <div className={isUser ? "msg-bubble" : "msg-text"}>
        <div className="markdown-body">
          <ReactMarkdown remarkPlugins={[remarkGfm]}>{msg.content}</ReactMarkdown>
        </div>
      </div>
      {/* Server and browser format a local time differently; the time is right on first paint. */}
      <div className="msg-meta">
        <span suppressHydrationWarning>{formatTime(msg.created_at)}</span>{model}
        <button
          type="button"
          className="msg-actions-btn"
          aria-label={preview ? `Message actions: ${preview}` : "Message actions"}
          aria-haspopup="dialog"
          onClick={(e) => { e.stopPropagation(); onOpenActions(); }}
        >
          <Icon name="more" size={16} />
        </button>
      </div>
    </div>
  );
}

const STARTERS: { icon: IconName; label: string; text: string }[] = [
  { icon: "user", label: "Interview me", text: "interview me" },
  { icon: "calendar", label: "Plan my day", text: "What is on my calendar today, and when do I need to leave for each thing?" },
  { icon: "map-pin", label: "Where do I need to be next?", text: "Where do I need to be next, and when should I leave?" },
  { icon: "calendar", label: "Add something to my calendar", text: "Add something to my calendar — ask me what and when." },
  { icon: "edit", label: "Draft an email", text: "Draft an email for me — ask me who to and what to say." },
];

/* ── Chat page ──────────────────────────────────────────── */
export default function ChatPage() {
  // Stable client instance — avoids reconstructing on every render.
  const supabase = useMemo(() => createClient(), []);

  // Messages are stamped with the thread they belong to. The open thread is
  // derived (pinning can change the default), so an unstamped array could show
  // one thread's messages under another thread's header.
  const [messagesState, setMessagesState] = useState<{ threadId: string | null; rows: Message[] }>({
    threadId: null,
    rows: [],
  });
  const [input, setInput] = useState("");
  const [thinking, setThinking] = useState<ThinkingLevel>("auto");
  const [loading, setLoading] = useState(false);
  // The thread a reply is awaited in. Derived with the last message below, so it
  // clears itself when the reply lands or the thread changes; no effect needed.
  const [awaitingThread, setAwaitingThread] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  // Approvals: this thread's, plus every one still waiting (the tray lists them all).
  const [actions, setActions] = useState<Action[]>([]);
  const [trayOpen, setTrayOpen] = useState(false);
  const reloadActionsRef = useRef<() => void>(() => {});
  const [error, setError] = useState<string | null>(null);
  const [userName, setUserName] = useState("");
  const [userId, setUserId] = useState<string | null>(null);
  const [workerOffline, setWorkerOffline] = useState(false);
  const [connStatus, setConnStatus] = useState<"connected" | "reconnecting" | "error">("reconnecting");
  const [threads, setThreads] = useState<Thread[]>([]);
  // PS-59: until the thread list lands, the empty state would flash "Hey there".
  const [threadsLoaded, setThreadsLoaded] = useState(false);
  // Which thread the user picked. The open one is derived below rather than
  // stored, so archiving or deleting the open thread falls back by itself.
  const [pickedThreadId, setPickedThreadId] = useState<string | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [sheetBusy, setSheetBusy] = useState(false);
  const [sheetError, setSheetError] = useState<string | null>(null);
  // Search (PS-9). The database does the matching (search_threads over the FTS
  // index); this holds the query and the last answer. The sequence number drops
  // an answer that a later keystroke has already replaced.
  const [searchQuery, setSearchQuery] = useState("");
  const [searchHits, setSearchHits] = useState<ThreadHit[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  // Topic drift (PS-11): a question, not a move. Cleared by either answer, by
  // sending something on-topic, or by switching thread.
  const [drift, setDrift] = useState(false);
  // Command palette (PS-24): Ctrl/Cmd-K, or the header button on a phone.
  const [paletteOpen, setPaletteOpen] = useState(false);
  // PS-49: the user message whose steps are live (or whose chip is showing).
  const [liveStepsFor, setLiveStepsFor] = useState<string | null>(null);
  // PS-60: while the mic is listening the composer is shown as text arrives and
  // stays read-only, so a send cannot race the dictation.
  const [voiceListening, setVoiceListening] = useState(false);
  // PS-59: the "New message" pill, history loading, and the open message sheet.
  // The pill is stamped with its thread so a thread change cannot carry it over.
  const [pill, setPill] = useState<{ threadId: string | null; shown: boolean }>({
    threadId: null,
    shown: false,
  });
  const [loadedThreadId, setLoadedThreadId] = useState<string | null>(null);
  const [actionMsgId, setActionMsgId] = useState<string | null>(null);
  // PS-73: the user message whose reply has passed 20 s, so the slow line can
  // show without a second clock state on every render.
  const [slowFor, setSlowFor] = useState<string | null>(null);
  const searchSeq = useRef(0);
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // The polling fallback below runs inside an interval created once, so it
  // cannot read `connStatus` — it would close over "reconnecting" forever and
  // poll for the life of the page. The ref is what the interval actually reads.
  const connStatusRef = useRef<"connected" | "reconnecting" | "error">("reconnecting");
  const offlineTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const channelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const { lines: liveSteps, failed: liveTurnFailed } = useLiveSteps(liveStepsFor, supabase);

  const clearOfflineTimer = () => {
    if (offlineTimerRef.current) {
      clearTimeout(offlineTimerRef.current);
      offlineTimerRef.current = null;
    }
    setWorkerOffline(false);
  };

  useEffect(() => {
    (async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (user) setUserId(user.id);

      const { data: profile } = await supabase
        .from("user_profile")
        .select("content")
        .limit(1)
        .maybeSingle();
      if (profile?.content) {
        // The `**Name:**` line, not the H1 — the H1 is "# About Me", so the
        // old heading match greeted you as "Hey, About Me."
        const match = profile.content.match(/^\*\*Name:\*\*\s*(.+?)\s*$/m);
        if (match) { setUserName(match[1].split(/\s+/)[0]); return; }
      }
      if (user?.email) setUserName(user.email.split("@")[0]);
    })();
  }, [supabase]);

  // The thread list, read once on mount. The 3-active cap lives in the
  // database, not here: this only shows what the database returns, and the
  // writes below keep this list in step without refetching.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const { data, error: loadErr } = await supabase
        .from("threads")
        .select("id,title,status,pinned,is_general,last_active_at,summary")
        // Soft-deleted threads stay in the table and must not show up here.
        .is("deleted_at", null)
        .order("last_active_at", { ascending: false });
      if (cancelled) return;
      if (loadErr) {
        setSheetError(threadErrorMessage(loadErr.message));
        setThreadsLoaded(true);
        return;
      }
      setThreads((data ?? []).filter(isThread));
      setThreadsLoaded(true);
    })();
    return () => {
      cancelled = true;
    };
  }, [supabase]);

  // Clear a pending debounce on unmount. Cleanup only: nothing here sets state,
  // so it cannot cascade a render.
  useEffect(() => () => {
    if (searchTimer.current) clearTimeout(searchTimer.current);
  }, []);

  // Search, debounced in the handler rather than an effect. An effect that sets
  // `searching` synchronously renders twice per keystroke for nothing, and the
  // lint rule refuses it. Typing again bumps the sequence, so a slow answer
  // cannot overwrite the results for a newer query. One RPC over the FTS index,
  // no model call.
  const applySearch = (raw: string) => {
    setSearchQuery(raw);
    const q = raw.trim();
    searchSeq.current += 1;
    const seq = searchSeq.current;

    if (searchTimer.current) {
      clearTimeout(searchTimer.current);
      searchTimer.current = null;
    }

    if (!q) {
      setSearchHits([]);
      setSearching(false);
      setSearchError(null);
      return;
    }

    setSearching(true);
    setSearchError(null);
    searchTimer.current = setTimeout(() => {
      void (async () => {
        const { data, error: rpcErr } = await supabase.rpc("search_threads", {
          p_query: q,
          p_limit: 20,
        });
        if (seq !== searchSeq.current) return;
        setSearching(false);
        if (rpcErr) {
          setSearchHits([]);
          setSearchError(`Search failed: ${rpcErr.message}`);
          return;
        }
        setSearchError(null);
        setSearchHits((Array.isArray(data) ? data : []).filter(isThreadHit));
      })();
    }, 300);
  };

  // Derived, not stored: a mutation that changes the list also changes which
  // thread is open, and that should not be a second write.
  const activeThreads = partition(threads).active;
  const activeThreadId =
    pickedThreadId && activeThreads.some((t) => t.id === pickedThreadId)
      ? pickedThreadId
      : (defaultThread(activeThreads)?.id ?? null);
  const messages = activeThreadId && messagesState.threadId === activeThreadId ? messagesState.rows : EMPTY_MESSAGES;
  const showNewMessage = activeThreadId !== null && pill.threadId === activeThreadId && pill.shown;

  const bottomRef = useRef<HTMLDivElement>(null);
  const streamRef = useRef<HTMLDivElement>(null);
  const atBottomRef = useRef(true);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const threadId = activeThreadId;

  useEffect(() => {
    if (!threadId) return;
    atBottomRef.current = true;
    let cancelled = false;
    const seen = new Set<string>();

    const mergeMessages = (rows: Message[]) => {
      setMessagesState((prev) => {
        const base = prev.threadId === threadId ? prev.rows : [];
        const byId = new Map<string, Message>();
        for (const m of base) byId.set(m.id, m);

        // Return `prev` untouched when the poll brought nothing new. Building a
        // fresh array every 4 seconds gave `messages` a new identity on every
        // poll, which re-ran the scroll effect and yanked the view back to the
        // bottom — making it impossible to read anything but the last message.
        let changed = prev.threadId !== threadId;
        for (const m of rows) {
          seen.add(m.id);
          const known = byId.get(m.id);
          if (!known || known.content !== m.content || known.model_used !== m.model_used) {
            byId.set(m.id, m);
            changed = true;
          }
        }
        if (!changed) return prev;

        return {
          threadId,
          rows: Array.from(byId.values()).sort((a, b) =>
            a.created_at.localeCompare(b.created_at)
          ),
        };
      });
    };

    const appendMessage = (row: Message) => {
      if (seen.has(row.id)) return;
      seen.add(row.id);
      mergeMessages([row]);
    };

    const loadHistory = async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (cancelled) return;
      if (!user) {
        setLoadedThreadId(threadId);
        return;
      }
      const { data, error: loadErr } = await supabase
        .from("messages")
        .select("*")
        .eq("user_id", user.id)
        // Without this, soft-deleted messages come straight back — which is why
        // Settings → Clear history looked like it did nothing at all.
        .eq("is_deleted", false)
        .eq("thread_id", threadId)
        // Descending, so the limit takes the NEWEST hundred. Ascending + limit
        // returns the OLDEST hundred, which is why the chat was showing June's
        // briefings and nothing since. mergeMessages sorts, so order in is free.
        .order("created_at", { ascending: false })
        .limit(MAX_MESSAGES_LOADED);

      if (cancelled) return;
      if (loadErr) {
        setError(`Failed to load history: ${loadErr.message}`);
        setLoadedThreadId(threadId);
        return;
      }
      if (data) {
        mergeMessages(data.filter(isMessage));
        // Clear offline warning if new assistant messages arrived via poll
        if (data?.some((m: unknown) => isMessage(m) && (m as Message).role === "assistant")) {
          clearOfflineTimer();
        }
      }
      setLoadedThreadId(threadId);
    };

    // RLS-filtered Realtime requires the user JWT on the socket.
    const { data: authListener } = supabase.auth.onAuthStateChange(
      (_event, session) => {
        if (session?.access_token) {
          supabase.realtime.setAuth(session.access_token);
        }
      }
    );

    const setupRealtimeChannel = async () => {
      if (cancelled) return;
      if (channelRef.current) {
        supabase.removeChannel(channelRef.current);
        channelRef.current = null;
      }
      const { data: { session } } = await supabase.auth.getSession();
      if (cancelled) return;
      if (session?.access_token) {
        await supabase.realtime.setAuth(session.access_token);
      }

      const channel = supabase.channel("messages-realtime");
      channelRef.current = channel;

      channel
        .on(
          "postgres_changes",
          { event: "INSERT", schema: "public", table: "messages" },
          (payload) => {
            const row = payload.new;
            // The channel is per user, not per thread, so a reply in another
            // thread would otherwise land in this conversation.
            if (row?.thread_id && row.thread_id !== threadId) return;
            if (!isMessage(row)) return;
            appendMessage(row);
            if (row.role === "assistant") clearOfflineTimer();
          }
        )
        .on('system', { event: 'disconnect' }, () => {
          if (cancelled) return;
          connStatusRef.current = "reconnecting";
            setConnStatus("reconnecting");
          setTimeout(() => {
            if (!cancelled) setupRealtimeChannel();
          }, 3000);
        })
        .subscribe((status, err) => {
          if (cancelled) return;
          if (status === "SUBSCRIBED") {
            connStatusRef.current = "connected";
            setConnStatus("connected");
            void loadHistory();
          } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
            connStatusRef.current = "error";
            setConnStatus("error");
            setError(`Realtime unavailable: ${err?.message ?? status}. Refresh to see new messages.`);
            void loadHistory();
          }
        });
    };

    void setupRealtimeChannel();

    // Polling FALLBACK, and now actually a fallback. This used to run
    // unconditionally alongside a healthy Realtime channel, refetching the
    // whole history every four seconds — roughly 900 queries an hour per open
    // tab, and the likeliest reason the chat felt unsettled while reading it.
    //
    // Assigned once, so const. It was `let`, declared thirty lines earlier and
    // indented as though it sat inside setupRealtimeChannel, which is what made
    // the single assignment look like a reassignment to a reader.
    const pollInterval = setInterval(() => {
      if (connStatusRef.current === "connected") return;
      void loadHistory();
    }, 4000) as unknown as number;


    return () => {
      cancelled = true;
      clearInterval(pollInterval);
      authListener.subscription.unsubscribe();
      if (channelRef.current) supabase.removeChannel(channelRef.current);
    };
  }, [supabase, threadId]);

  // Approvals for this thread, and anything still waiting anywhere. Realtime asks
  // for a reload (it never patches by hand), so a card cannot drift from the row.
  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const load = async () => {
      let query = supabase
        .from("action_queue")
        .select("id,action_type,payload,status,tier,error,created_at,approved_at,executed_at,revised_at,thread_id")
        .neq("tier", "auto")
        .order("created_at", { ascending: false })
        .limit(60);
      query = threadId
        ? query.or(`thread_id.eq.${threadId},status.eq.awaiting_approval`)
        : query.eq("status", "awaiting_approval");
      const { data } = await query;
      if (!cancelled && data) setActions((data as unknown[]).filter(isAction));
    };
    const reload = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => { void load(); }, 250);
    };
    reloadActionsRef.current = reload;
    void load();
    const channel = supabase
      .channel(`chat-actions-${threadId ?? "none"}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "action_queue" }, reload)
      .subscribe();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
      supabase.removeChannel(channel);
    };
  }, [supabase, threadId]);

  // Messages and this thread's approvals, in the order they happened, so a card
  // sits right under the message that caused it.
  const timeline = useMemo(() => {
    const items: ({ kind: "message"; at: string; msg: Message } | { kind: "action"; at: string; action: Action })[] = [
      ...messages.map((msg) => ({ kind: "message" as const, at: msg.created_at, msg })),
      ...actions
        .filter((a) => threadId && a.thread_id === threadId)
        .map((action) => ({ kind: "action" as const, at: action.created_at, action })),
    ];
    return items.sort((a, b) => a.at.localeCompare(b.at));
  }, [messages, actions, threadId]);
  const pendingActions = actions.filter((a) => a.status === "awaiting_approval");

  // Keyed on the last message's id, not on the array. Scrolling belongs to "a
  // new message arrived", not to "state was set" — otherwise loading older
  // history also drags you to the bottom.
  const lastItem = timeline.length ? timeline[timeline.length - 1] : null;
  const lastItemId = lastItem ? (lastItem.kind === "message" ? lastItem.msg.id : lastItem.action.id) : null;
  // PS-59: a new item scrolls only when the reader is near the bottom. Otherwise
  // it raises the "New message" pill instead of yanking them away from what
  // they were reading.
  useEffect(() => {
    if (!lastItemId) return;
    const near = atBottomRef.current;
    setPill((prev) => ({
      threadId,
      shown: nextPill(prev.threadId === threadId ? prev.shown : false, "item", near),
    }));
    if (near) bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [lastItemId, threadId]);

  const onStreamScroll = () => {
    const el = streamRef.current;
    if (!el) return;
    const near = isNearBottom(el.scrollTop, el.clientHeight, el.scrollHeight);
    atBottomRef.current = near;
    setPill((prev) => ({
      threadId,
      shown: prev.threadId === threadId ? nextPill(prev.shown, "scroll", near) : false,
    }));
  };

  const jumpToLatest = () => {
    atBottomRef.current = true;
    setPill({ threadId, shown: false });
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  };

  const resetChatView = () => {
    atBottomRef.current = true;
    setPill({ threadId: null, shown: false });
    setActionMsgId(null);
    setThinking("auto");
  };

  const closeMessageSheet = useCallback(() => setActionMsgId(null), []);

  /* Auto-resize textarea */
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = Math.min(el.scrollHeight, 120) + "px";
  }, [input]);

  const send = async (override?: string) => {
    const raw = (override ?? input).trim();
    if (!raw || loading || voiceListening) return;
    const text = withThinkingPrefix(raw, thinking);
    if (override === undefined) setInput("");
    setLoading(true);
    setError(null);

    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error("Not authenticated");
      if (!activeThreadId) throw new Error("No thread is open");
      const { data, error: insertErr } = await supabase
        .from("messages")
        .insert({ role: "user", content: text, model_used: "user", user_id: user.id, thread_id: activeThreadId })
        .select()
        .single();

      if (insertErr) throw insertErr;
      // The chip applies to this message only; the next one starts on Auto.
      setThinking("auto");
      // Show the user message immediately; worker reply arrives via Realtime.
      if (data && isMessage(data)) {
        atBottomRef.current = true;
        setPill({ threadId: activeThreadId, shown: false });
        setLiveStepsFor(data.id);
        setMessagesState((prev) => {
          const base = prev.threadId === activeThreadId ? prev.rows : [];
          if (base.some((m) => m.id === data.id)) return prev;
          return {
            threadId: activeThreadId,
            rows: [...base, data].sort((a, b) =>
              a.created_at.localeCompare(b.created_at)
            ),
          };
        });
      }
      // Topic drift (PS-11): compare with this thread's rolling summary plus the
      // last three messages it already had. Deterministic; no model call.
      const context = [
        threads.find((t) => t.id === activeThreadId)?.summary ?? "",
        ...messages.slice(-3).map((m) => m.content),
      ];
      setDrift(topicDrift(raw, context).drifting);

      setAwaitingThread(activeThreadId);
      offlineTimerRef.current = setTimeout(() => setWorkerOffline(true), 12000);
    } catch (e) {
      // The text was cleared on the way in; a failed send must not eat it.
      if (override === undefined) setInput(raw);
      const msg = e instanceof Error ? e.message : "unknown error";
      setError(`Send failed: ${msg}`);
    } finally {
      setLoading(false);
    }
  };

  const clearThread = async () => {
    setMenuOpen(false);
    if (!userId || !activeThreadId) return;
    if (!window.confirm("Clear this thread's messages?")) return;
    // Soft delete. This was once a hard DELETE that took the whole history, and
    // the agent_turns traces with it; CLAUDE.md says soft-delete only.
    const { error: clearErr } = await supabase
      .from("messages")
      .update({ is_deleted: true })
      .eq("user_id", userId)
      .eq("thread_id", activeThreadId);
    if (clearErr) {
      setError(`Could not clear the thread: ${clearErr.message}`);
      return;
    }
    setMessagesState({ threadId: activeThreadId, rows: [] });
    resetChatView();
  };

  const activeThread = threads.find((t) => t.id === activeThreadId) ?? null;

  // New thread. The cap is in the database: with 3 active, open_thread refuses
  // and names the thread it would archive in `details`. Confirming is a second
  // call with that id — a stale tab that confirmed a different thread is
  // refused rather than archiving something the user never saw.
  const createThread = async (confirmArchiveId?: string | null) => {
    setSheetBusy(true);
    setSheetError(null);
    const { data, error: rpcErr } = await supabase.rpc("open_thread", {
      p_title: "New thread",
      p_confirm_archive_id: confirmArchiveId ?? null,
    });
    setSheetBusy(false);

    if (rpcErr) {
      if (rpcErr.message?.includes("archive_confirmation_required")) {
        const victim = threads.find((t) => t.id === rpcErr.details);
        const archive = window.confirm(
          `Archive “${victim?.title ?? "the oldest thread"}”?\n\nOnly 3 threads can be active at once. You can reopen it from this sheet later.`
        );
        if (archive) await createThread(rpcErr.details);
        return;
      }
      setSheetError(threadErrorMessage(rpcErr.message ?? "Could not create a thread."));
      return;
    }

    const created: unknown = data;
    if (!isThread(created)) {
      setSheetError("The thread was created, but the reply could not be read. Reopen this sheet.");
      return;
    }
    // open_thread returns the new row, so the list stays right without a
    // refetch — and the thread it archived, if any, is the one just confirmed.
    setThreads((prev) => [
      created,
      ...prev.map((x) => (x.id === confirmArchiveId ? ({ ...x, status: "archived" } as Thread) : x)),
    ]);
    setPickedThreadId(created.id);
    setMessagesState({ threadId: created.id, rows: [] });
    resetChatView();
    setDrift(false);
    setSheetOpen(false);
  };

  const selectThread = (id: string) => {
    if (id !== activeThreadId) {
      setMessagesState({ threadId: id, rows: [] });
      resetChatView();
    }
    setPickedThreadId(id);
    setDrift(false);
    setSheetError(null);
    setSheetOpen(false);
  };

  const renameThread = async (id: string, title: string) => {
    const { error: updErr } = await supabase.from("threads").update({ title }).eq("id", id);
    if (updErr) {
      setSheetError(threadErrorMessage(updErr.message));
      return;
    }
    setThreads((prev) => prev.map((t) => (t.id === id ? { ...t, title } : t)));
  };

  const togglePin = async (t: Thread) => {
    const { error: updErr } = await supabase
      .from("threads")
      .update({ pinned: !t.pinned })
      .eq("id", t.id);
    if (updErr) {
      setSheetError(threadErrorMessage(updErr.message));
      return;
    }
    setThreads((prev) => prev.map((x) => (x.id === t.id ? { ...x, pinned: !x.pinned } : x)));
  };

  const archiveThread = async (t: Thread) => {
    if (!window.confirm(`Archive “${t.title}”?\n\nYou can reopen it from this sheet later.`)) return;
    const { error: updErr } = await supabase
      .from("threads")
      .update({ status: "archived" })
      .eq("id", t.id);
    if (updErr) {
      setSheetError(threadErrorMessage(updErr.message));
      return;
    }
    // The open thread is derived, so archiving it falls back to the newest
    // active one by itself; only the messages need clearing.
    if (activeThreadId === t.id) {
      setMessagesState({ threadId: null, rows: [] });
      resetChatView();
    }
    setThreads((prev) =>
      prev.map((x) => (x.id === t.id ? ({ ...x, status: "archived" } as Thread) : x))
    );
  };

  const reopenThread = async (t: Thread, confirmArchiveId?: string | null) => {
    setSheetError(null);
    const { error: rpcErr } = await supabase.rpc("reopen_thread", {
      p_id: t.id,
      p_confirm_archive_id: confirmArchiveId ?? null,
    });
    if (rpcErr) {
      if (rpcErr.message?.includes("archive_confirmation_required")) {
        const victim = threads.find((x) => x.id === rpcErr.details);
        const archive = window.confirm(
          `Archive “${victim?.title ?? "the oldest thread"}” to reopen “${t.title}”?`
        );
        if (archive) await reopenThread(t, rpcErr.details);
        return;
      }
      setSheetError(threadErrorMessage(rpcErr.message ?? "Could not reopen that thread."));
      return;
    }
    setThreads((prev) =>
      prev.map((x) => {
        if (x.id === confirmArchiveId) return { ...x, status: "archived" } as Thread;
        if (x.id === t.id) return { ...x, status: "active" } as Thread;
        return x;
      })
    );
    setPickedThreadId(t.id);
    setMessagesState({ threadId: t.id, rows: [] });
    resetChatView();
    setDrift(false);
    setSheetOpen(false);
  };

  // A hit is a thread id, not a row: take the thread from the list so the sheet's
  // own rules still apply. An archived hit goes through reopenThread, so the LRU
  // thread is archived only after the same confirm the list uses.
  // Ctrl/Cmd-K opens the palette wherever focus is in the app shell. The
  // listener only reads the modifier and the key, so it is safe to keep on
  // while a sheet is open.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((open) => !open);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  /** Archive search shared by the thread sheet and the palette: one RPC, one
   *  limit, one mapping. Throws so the palette can say what went wrong. */
  const searchArchive = async (raw: string): Promise<ThreadHit[]> => {
    const q = raw.trim();
    if (!q) return [];
    const { data, error: rpcErr } = await supabase.rpc("search_threads", {
      p_query: q,
      p_limit: 20,
    });
    if (rpcErr) throw new Error(rpcErr.message);
    return (Array.isArray(data) ? data : []).filter(isThreadHit);
  };

  const selectHit = (hit: ThreadHit) => {
    const known = threads.find((t) => t.id === hit.thread_id);
    applySearch("");
    if (!known) {
      setSheetError("That thread is no longer in your list. Close and reopen this sheet.");
      return;
    }
    if (known.status === "active") {
      selectThread(known.id);
      return;
    }
    void reopenThread(known);
  };

  const deleteThread = async (t: Thread) => {
    if (!window.confirm(`Delete “${t.title}”?\n\nIts messages are kept; the thread leaves this list.`)) return;
    // Soft delete only. CLAUDE.md forbids hard deletes of threads or messages.
    const { error: updErr } = await supabase
      .from("threads")
      .update({ deleted_at: new Date().toISOString() })
      .eq("id", t.id);
    if (updErr) {
      setSheetError(threadErrorMessage(updErr.message));
      return;
    }
    if (activeThreadId === t.id) {
      setMessagesState({ threadId: null, rows: [] });
      setPickedThreadId(null);
      resetChatView();
    }
    setThreads((prev) => prev.filter((x) => x.id !== t.id));
  };

  const liveIndex = liveStepsFor ? messages.findIndex((m) => m.id === liveStepsFor) : -1;
  const liveReply = liveIndex >= 0
    ? messages.slice(liveIndex + 1).find((m) => m.role === "assistant")
    : undefined;
  const lastMessage = messages.length ? messages[messages.length - 1] : null;
  const pendingReply = awaitingThread === activeThreadId && lastMessage?.role === "user";
  const waiting = pendingReply && !workerOffline;

  // Start the 20 s slow clock when a message starts waiting. The callback is
  // the only setState, so the effect does not cascade a render.
  useEffect(() => {
    if (!pendingReply || !liveStepsFor) return;
    const messageId = liveStepsFor;
    const timer = setTimeout(() => setSlowFor(messageId), SLOW_REPLY_MS);
    return () => clearTimeout(timer);
  }, [pendingReply, liveStepsFor]);
  const slow = showSlowReply(pendingReply, slowFor === liveStepsFor);
  const connLabel = connStatus === "connected" ? "Connected" : connStatus === "reconnecting" ? "Reconnecting" : "Offline";
  const connClass = connStatus === "connected" ? "conn-ok" : connStatus === "reconnecting" ? "conn-wait" : "conn-bad";
  const canSend = !loading && !voiceListening && !!input.trim() && !!activeThreadId;
  const historyLoading = !threadsLoaded || (!!threadId && loadedThreadId !== threadId);
  const actionMsg = actionMsgId ? (messages.find((m) => m.id === actionMsgId) ?? null) : null;

  return (
    <div className="chat">
      {sheetOpen && (
        <ThreadSheet
          threads={threads}
          activeId={activeThreadId}
          error={sheetError}
          busy={sheetBusy}
          searchQuery={searchQuery}
          searchHits={searchHits}
          searching={searching}
          searchError={searchError}
          onSearchChange={applySearch}
          onSelectHit={selectHit}
          onClose={() => { setSheetOpen(false); setSheetError(null); applySearch(""); }}
          onSelect={selectThread}
          onNew={() => { void createThread(); }}
          onRename={(id, title) => { void renameThread(id, title); }}
          onTogglePin={(t) => { void togglePin(t); }}
          onArchive={(t) => { void archiveThread(t); }}
          onDelete={(t) => { void deleteThread(t); }}
          onReopen={(t) => { void reopenThread(t); }}
        />
      )}

      {menuOpen && (
        <>
          <div className="scrim" onClick={() => setMenuOpen(false)} aria-hidden="true" />
          <div className="sheet" role="dialog" aria-modal="true" aria-label="Thread actions">
            <button
              className="btn btn-danger"
              style={{ width: "100%", display: "flex", alignItems: "center", justifyContent: "center", gap: "var(--space-2)" }}
              onClick={() => { void clearThread(); }}
              disabled={!messages.length}
            >
              <Icon name="trash" size={18} /> Clear messages in this thread
            </button>
            <button className="btn" style={{ width: "100%", marginTop: "var(--space-2)" }} onClick={() => setMenuOpen(false)}>
              Cancel
            </button>
          </div>
        </>
      )}

      {/* Header: the open thread (tap = thread sheet), new thread, connection, more */}
      <header className="chat-header">
        <button
          className="chat-title"
          onClick={() => { setSheetError(null); applySearch(""); setSheetOpen(true); }}
          aria-haspopup="dialog"
          aria-label={`Threads, ${activeThread?.title ?? "none open"}`}
        >
          <span>{activeThread?.title ?? "Threads"}</span>
          <Icon name="chevron-down" size={18} />
        </button>
        <span className={`conn-dot ${connClass}`} role="img" aria-label={connLabel} title={connLabel} />
        <button className="icon-btn" aria-label="Commands" onClick={() => setPaletteOpen(true)}>
          <Icon name="search" size={20} />
        </button>
        <button className="icon-btn" aria-label="New thread" onClick={() => { void createThread(); }} disabled={sheetBusy}>
          <Icon name="plus" size={20} />
        </button>
        <button className="icon-btn" aria-label="Thread actions" onClick={() => setMenuOpen(true)} disabled={!activeThreadId}>
          <Icon name="more" size={20} />
        </button>
      </header>

      {/* Message stream */}
      <div className="chat-stream-wrap">
        <div className="chat-stream" ref={streamRef} onScroll={onStreamScroll}>
          {historyLoading ? (
            <ChatSkeleton />
          ) : (
            <>
              {timeline.length === 0 && !error && (
                <div className="chat-empty">
                  <h2>{userName ? `Hey, ${userName}.` : "Hey there."}</h2>
                  <p className="t-sm muted" style={{ marginTop: "var(--space-2)" }}>What are we working on?</p>
                  {activeThreadId && (
                    <div className="starters">
                      {STARTERS.map((st) => (
                        <button key={st.label} className="starter" onClick={() => { void send(st.text); }} disabled={loading || voiceListening}>
                          <Icon name={st.icon} size={20} />
                          <span>{st.label}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {timeline.map((item) => {
                if (item.kind === "action") {
                  return (
                    <ApprovalCard
                      key={item.action.id}
                      action={item.action}
                      onChanged={() => reloadActionsRef.current()}
                    />
                  );
                }
                const msg = item.msg;
                return (
                  <Fragment key={msg.id}>
                    <MessageRow msg={msg} onOpenActions={() => setActionMsgId(msg.id)} />
                    {/* PS-49: the steps while this message has no reply yet, then a
                        chip into Traces once the answer has landed. */}
                    {msg.id === liveStepsFor && !liveReply && <LiveSteps lines={liveSteps} />}
                    {showFailedReply(liveReply?.id === msg.id, liveTurnFailed) && (
                      <Link href={TRACES_HREF} className="chat-problem">
                        {FAILED_REPLY_TEXT}
                      </Link>
                    )}
                    {liveReply?.id === msg.id && <StepChip count={liveSteps.length} />}
                  </Fragment>
                );
              })}

              {waiting && liveSteps.length === 0 && <Typing />}
            </>
          )}

          {slow && (
            <div className="chat-notice" role="status">
              {SLOW_REPLY_TEXT}
            </div>
          )}

          {workerOffline && (
            <div className="chat-notice" role="status">
              Sunday&apos;s worker looks offline. Your message is saved and will be answered when it reconnects.
            </div>
          )}

          <div ref={bottomRef} />
        </div>
        {showNewMessage && !historyLoading && timeline.length > 0 && (
          <button type="button" className="new-msg-pill" onClick={jumpToLatest}>
            <Icon name="arrow-down" size={16} />
            New message
          </button>
        )}

      </div>

      {error && (
        <div className="error-bar" role="alert" style={{ margin: "0 var(--space-4) var(--space-2)" }}>
          {error}
        </div>
      )}

      {/* Announced politely, without moving focus (WCAG 4.1.3). */}
      <div className="sr-only" role="status" aria-live="polite">
        {pendingActions.length > 0 ? `${pendingActions.length} ${pendingActions.length === 1 ? "action is" : "actions are"} waiting for your approval` : ""}
      </div>
      {pendingActions.length > 0 && (
        <button className="appr-pill" onClick={() => setTrayOpen(true)} aria-haspopup="dialog">
          <Icon name="approvals" size={18} />
          {pendingActions.length} waiting for your OK
        </button>
      )}

      {trayOpen && (
        <>
          <div className="scrim" onClick={() => setTrayOpen(false)} aria-hidden="true" />
          <div className="sheet appr-tray" role="dialog" aria-modal="true" aria-label="Waiting for your approval">
            <div className="row" style={{ justifyContent: "space-between" }}>
              <h2>Waiting for your OK</h2>
              <button className="icon-btn" aria-label="Close" onClick={() => setTrayOpen(false)}><Icon name="x" size={20} /></button>
            </div>
            {pendingActions.length === 0 && <p className="empty">All clear.</p>}
            {pendingActions.map((a) => (
              <ApprovalCard key={a.id} action={a} onChanged={() => reloadActionsRef.current()} />
            ))}
          </div>
        </>
      )}

      {drift && (
        <DriftPrompt
          onDismiss={() => setDrift(false)}
          onNewThread={() => { setDrift(false); void createThread(); }}
        />
      )}

      {actionMsg && (
        <MessageSheet
          key={actionMsg.id}
          content={actionMsg.content}
          supabase={supabase}
          onClose={closeMessageSheet}
        />
      )}

      {paletteOpen && (
        <CommandPalette
          threads={threads}
          activeThreadId={activeThreadId}
          onNewThread={() => { void createThread(); }}
          onSelectThread={selectThread}
          onSearch={searchArchive}
          onOpenHit={selectHit}
          onClose={() => setPaletteOpen(false)}
        />
      )}

      {/* Composer: 16px text so phones do not zoom in, 44px mic and send buttons */}
      <div className="chat-composer-wrap">
        <ThinkingChip
          value={thinking}
          onChange={setThinking}
          disabled={voiceListening || !activeThreadId}
        />
        <div className="chat-composer">
        <textarea
          className="chat-input"
          ref={textareaRef}
          disabled={!activeThreadId}
          readOnly={voiceListening}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            // Guard IME composition (Japanese/Chinese/Korean input)
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void send();
            }
          }}
          placeholder={voiceListening ? "Listening… speak now" : activeThreadId ? "Message Sunday…" : "Start a thread first…"}
          aria-label="Message Sunday"
          rows={1}
        />
        <VoiceButton
          value={input}
          onChange={setInput}
          onError={setError}
          onListeningChange={setVoiceListening}
          threadId={activeThreadId}
        />
        <button className="chat-send" onClick={() => { void send(); }} disabled={!canSend} aria-label="Send message">
          <Icon name="send" size={20} />
        </button>
        </div>
      </div>
    </div>
  );
}
