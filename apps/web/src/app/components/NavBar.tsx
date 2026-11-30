"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import NotificationPanel from "./NotificationPanel";

/* ── Tab definitions ──────────────────────────────────────── */
const TABS = [
  { href: "/",          label: "Today",    icon: "today"    },
  { href: "/chat",      label: "Chat",     icon: "chat"     },
  { href: "/travel",    label: "Travel",   icon: "travel"   },
  { href: "/board",     label: "Board",    icon: "board"    },
  { href: "/more",      label: "More",     icon: "more"     },
] as const;

/* ── Minimal SVG icons (16×16, stroke-based) ──────────────── */
function TabIcon({ name, active }: { name: string; active: boolean }) {
  const stroke = active ? "var(--color-primary)" : "currentColor";
  const props = { width: 20, height: 20, viewBox: "0 0 24 24", fill: "none", stroke, strokeWidth: 1.75, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };

  switch (name) {
    case "travel":
      return (
        <svg {...props}>
          <path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z" />
          <circle cx="12" cy="10" r="3" />
        </svg>
      );
    case "chat":
      return (
        <svg {...props}>
          <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
        </svg>
      );
    case "board":
      return (
        <svg {...props}>
          <rect x="3" y="3" width="7" height="7" rx="1" />
          <rect x="14" y="3" width="7" height="7" rx="1" />
          <rect x="3" y="14" width="7" height="7" rx="1" />
          <rect x="14" y="14" width="7" height="7" rx="1" />
        </svg>
      );
    case "schedule":
      return (
        <svg {...props}>
          <rect x="3" y="4" width="18" height="18" rx="2" ry="2" />
          <line x1="16" y1="2" x2="16" y2="6" />
          <line x1="8" y1="2" x2="8" y2="6" />
          <line x1="3" y1="10" x2="21" y2="10" />
        </svg>
      );
    case "today":
      return (
        <svg {...props}>
          <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
          <polyline points="9 22 9 12 15 12 15 22" />
        </svg>
      );
    case "tasks":
      return (
        <svg {...props}>
          <polyline points="9 11 12 14 22 4" />
          <path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" />
        </svg>
      );
    case "more":
      return (
        <svg {...props}>
          <circle cx="12" cy="12" r="1" />
          <circle cx="19" cy="12" r="1" />
          <circle cx="5" cy="12" r="1" />
        </svg>
      );
    default:
      return null;
  }
}

/* The pending-approval badge this file used to own now lives in the
   notification bell, which subscribes to the same table. The hook was left
   behind, unread — so every page kept a second realtime channel open to count
   something nothing displayed. */

/* ── NavBar Component ─────────────────────────────────────── */
export default function NavBar() {
  const pathname = usePathname();
  // Approvals are the one thing that waits on the owner and they now live under
  // More, so the More tab carries a dot while any are pending. A plain count on
  // each navigation, not a second realtime channel (that was deliberately removed:
  // the bell already subscribes to the same table).
  const [pending, setPending] = useState(0);
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const supabase = createClient();
      const { data: { user } } = await supabase.auth.getUser();
      if (cancelled || !user) return;
      const { count, error } = await supabase
        .from("action_queue")
        .select("*", { count: "exact", head: true })
        .eq("user_id", user.id)
        .eq("status", "awaiting_approval");
      if (!cancelled && !error) setPending(count ?? 0);
    })().catch(() => { /* no dot is better than a wrong dot */ });
    return () => { cancelled = true; };
  }, [pathname]);

  // Hide nav on login page
  if (pathname === "/login") return null;

  return (
    <>
      {/* Top bar */}
      <header style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        borderBottom: "1px solid var(--color-border)",
        background: "var(--color-surface)",
        padding: "var(--safe-area-top) var(--space-5) 0",
        position: "sticky",
        top: 0,
        zIndex: 50,
        height: "var(--nav-top-total)",
        flexShrink: 0,
      }}>
        <span style={{
          fontFamily: "var(--font-mono)",
          fontWeight: 500,
          color: "var(--color-primary)",
          letterSpacing: "-0.02em",
          fontSize: "0.875rem",
        }}>
          Project Sunday
        </span>
        <div style={{ display: "flex", alignItems: "center" }}>
          <NotificationPanel />
        </div>
      </header>

      {/* Bottom tab bar */}
      <nav style={{
        display: "flex",
        position: "fixed",
        bottom: 0,
        left: 0,
        right: 0,
        zIndex: 50,
        background: "var(--color-surface)",
        backdropFilter: "blur(12px)",
        WebkitBackdropFilter: "blur(12px)",
        borderTop: "1px solid var(--color-border)",
        height: "calc(60px + env(safe-area-inset-bottom))",
        paddingBottom: "env(safe-area-inset-bottom)",
        alignItems: "stretch",
      }}>
        {TABS.map(({ href, label, icon }) => {
          const active = href === "/" ? pathname === "/" : pathname.startsWith(href);

          return (
            <Link
              key={href}
              href={href}
              style={{
                flex: 1,
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                justifyContent: "center",
                gap: "4px",
                textDecoration: "none",
                color: active ? "var(--color-primary)" : "var(--color-text-faint)",
                position: "relative",
                transition: "color 150ms",
                WebkitTapHighlightColor: "transparent",
              }}
            >
              <span style={{
                position: "relative",
                display: "flex",
                background: active ? "var(--color-primary-faint)" : "transparent",
                borderRadius: "9999px",
                padding: "4px 12px",
                transition: "background 150ms",
              }}>
                <TabIcon name={icon} active={active} />
              </span>
              <span style={{
                fontSize: "var(--text-2xs)",
                fontWeight: active ? 600 : 400,
                letterSpacing: "0.04em",
                textTransform: "uppercase",
              }}>
                {label}
              </span>
              {icon === "more" && pending > 0 && (
                <span
                  role="img"
                  aria-label={`${pending} awaiting approval`}
                  style={{
                    position: "absolute",
                    top: 6,
                    left: "calc(50% + 8px)",
                    width: 10,
                    height: 10,
                    borderRadius: "50%",
                    background: "var(--color-primary)",
                    border: "2px solid var(--color-surface)",
                  }}
                />
              )}
            </Link>
          );
        })}
      </nav>
    </>
  );
}
