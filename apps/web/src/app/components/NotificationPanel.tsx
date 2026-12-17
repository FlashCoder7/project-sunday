"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import Icon from "./Icon";
import "./NotificationPanel.css";
type Notif = {
  id: string;
  title: string;
  body: string | null;
  read: boolean;
  created_at: string;
  type: "approval" | "notification";
  href?: string;
};
export default function NotificationPanel() {
  // Memoised: a fresh client on every render made it a changing dependency,
  // which is why the effect below had to lie about its dependency list.
  const supabase = useMemo(() => createClient(), []);
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<Notif[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const panelRef = useRef<HTMLDivElement>(null);
  const loadNotifications = useCallback(async () => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;
    const [resApprovals, resNotifs] = await Promise.all([
      supabase
        .from("action_queue")
        .select("id, action_type, payload, created_at")
        .eq("user_id", user.id)
        .eq("status", "awaiting_approval")
        .order("created_at", { ascending: false })
        .limit(10),
      supabase
        .from("notifications")
        .select("id, title, body, read, created_at")
        .eq("user_id", user.id)
        .order("created_at", { ascending: false })
        .limit(20),
    ]);
    const approvals: Notif[] = (resApprovals.data || []).map((a) => ({
      id: a.id,
      title: `Action: ${(a.action_type as string).replace(/_/g, " ")}`,
      body: null,
      read: false,
      created_at: a.created_at as string,
      type: "approval",
      href: "/approvals",
    }));
    const notifs: Notif[] = (resNotifs.data || []).map((n) => ({
      id: n.id,
      title: n.title as string,
      body: n.body as string | null,
      read: n.read as boolean,
      created_at: n.created_at as string,
      type: "notification",
    }));
    const all = [...approvals, ...notifs].sort(
      (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
    );
    setItems(all);
    setUnreadCount(approvals.length + notifs.filter(n => !n.read).length);
  }, [supabase]);

  useEffect(() => {
    // Called through a function declared inside the effect: calling a
    // setState-containing one straight from an effect body is the cascading-
    // render pattern React now rejects.
    async function start() { await loadNotifications(); }
    void start();
    const channel = supabase.channel("notif-panel")
      .on("postgres_changes", { event: "*", schema: "public", table: "action_queue" }, () => void loadNotifications())
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "notifications" }, () => void loadNotifications())
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [supabase, loadNotifications]);

  // A ticking clock rather than Date.now() inside the renderer below. Reading
  // the clock during render is impure — two renders can disagree — and it also
  // meant "3m ago" stayed "3m ago" until something else re-rendered the panel.
  const [now, setNow] = useState(0);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const soon = setTimeout(tick, 0);
    const every = setInterval(tick, 60000);
    return () => { clearTimeout(soon); clearInterval(every); };
  }, []);
  // Close on outside click
  useEffect(() => {
    if (!open) return;
    const handler = (e: MouseEvent) => {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [open]);
  const markAllRead = async () => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;
    await supabase.from("notifications").update({ read: true }).eq("user_id", user.id).eq("read", false);
    setItems(prev => prev.map(n => n.type === "notification" ? { ...n, read: true } : n));
    setUnreadCount(items.filter(n => n.type === "approval").length);
  };
  const relativeTime = (iso: string) => {
    if (!now) return "";
    const diff = now - new Date(iso).getTime();
    const mins = Math.floor(diff / 60000);
    if (mins < 1) return "just now";
    if (mins < 60) return `${mins}m ago`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return `${hrs}h ago`;
    return `${Math.floor(hrs / 24)}d ago`;
  };
  return (
    <>
      {/* Bell button */}
      <button
        type="button"
        className="icon-btn notif-bell"
        onClick={() => setOpen(v => !v)}
        aria-label={unreadCount > 0 ? `Notifications, ${unreadCount} unread` : "Notifications"}
      >
        <Icon name="bell" size={20} />
        {unreadCount > 0 && <span className="notif-dot" aria-hidden="true" />}
      </button>
      {/* Slide-over panel */}
      {open && (
        <div className="notif-overlay">
          <div ref={panelRef} className="notif-panel">
            {/* Header */}
            <div className="notif-head">
              <span className="notif-title">Notifications</span>
              <div className="notif-actions">
                {unreadCount > 0 && (
                  <button type="button" className="link-btn notif-mark" onClick={markAllRead}>
                    Mark all read
                  </button>
                )}
                <button type="button" className="icon-btn" aria-label="Close notifications" onClick={() => setOpen(false)}>
                  <Icon name="x" size={18} />
                </button>
              </div>
            </div>
            {/* List */}
            <div className="notif-list">
              {items.length === 0 ? (
                <div className="empty">All quiet</div>
              ) : (
                items.map((item) => {
                  const content = (
                    <div className="notif-item" data-read={item.read ? "true" : "false"}>
                      <div className="notif-item-head">
                        <span className="notif-item-title">
                          {item.title}
                        </span>
                        {item.type === "approval" && (
                          <span className="chip chip-warning">Needs action</span>
                        )}
                      </div>
                      {item.body && <span className="t-sm muted">{item.body}</span>}
                      <span className="t-2xs faint">{relativeTime(item.created_at)}</span>
                    </div>
                  );
                  return item.href ? (
                    <Link key={item.id} href={item.href} className="notif-link" onClick={() => setOpen(false)}>
                      {content}
                    </Link>
                  ) : (
                    <div key={item.id}>{content}</div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
