"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import Icon, { type IconName } from "../components/Icon";
import "./more.css";

const MENU_ITEMS: { href: string; label: string; desc: string; icon: IconName }[] = [
  // First, because it is the only entry that is ever waiting on you.
  { href: "/approvals", label: "Approvals", desc: "Actions waiting for your OK", icon: "approvals" },
  { href: "/tasks",     label: "Tasks",     desc: "Everything you have to do", icon: "tasks" },
  { href: "/profile",   label: "Profile",   desc: "What the AI knows about you", icon: "user" },
  // Health and Traces live under Settings; Schedule is "Full week" on Today.
  { href: "/settings",  label: "Settings",  desc: "Account, places, health log, traces", icon: "settings" },
];

export default function MorePage() {
  // null means "not known yet, or the lookup failed". A count that silently
  // reads zero when the query failed is worse than no count at all — it says
  // there is nothing to approve, which is the exact bug this entry exists to
  // fix.
  const [pending, setPending] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;

    // Defined inside the effect on purpose: react-hooks/set-state-in-effect
    // flags a setState-containing function declared outside it, even an async
    // one. This is the same shape the traces page settled on.
    async function loadPending() {
      const supabase = createClient();
      const { data: { user } } = await supabase.auth.getUser();
      if (cancelled || !user) return;

      const { count, error } = await supabase
        .from("action_queue")
        .select("*", { count: "exact", head: true })
        .eq("user_id", user.id)
        .eq("status", "awaiting_approval");

      if (cancelled || error) return;
      setPending(count ?? 0);
    }

    void loadPending().catch(() => {
      /* Leave the count unknown; the row still renders its description. */
    });

    return () => { cancelled = true; };
  }, []);

  return (
    <div className="page">
      <header className="page-header">
        <h1 className="page-title">More</h1>
      </header>
      <div className="more-list">
        {MENU_ITEMS.map(({ href, label, desc, icon }) => {
          const waiting = href === "/approvals" && pending !== null && pending > 0;
          return (
            <Link
              key={href}
              href={href}
              className={`card tappable more-row${waiting ? " more-row-waiting" : ""}`}
            >
              <span className="more-icon"><Icon name={icon} size={22} /></span>
              <span className="more-body">
                <span className="more-label">{label}</span>
                <span className="more-desc">
                  {waiting
                    ? `${pending} action${pending === 1 ? "" : "s"} waiting for your approval`
                    : desc}
                </span>
              </span>
              {waiting && (
                <span aria-label={`${pending} pending`} className="more-badge">
                  {pending}
                </span>
              )}
              <span className="more-chevron"><Icon name="chevron-right" size={18} /></span>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
