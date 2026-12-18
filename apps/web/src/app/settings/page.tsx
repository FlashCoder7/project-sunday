"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import Icon from "../components/Icon";
import { createClient } from "@/lib/supabase/client";
import SavedPlaces from "./places";
import "./settings.css";

/* Tools live here rather than in the More menu: More is for things that are
   waiting on you, Settings is for the machinery. */
const TOOLS = [
  { href: "/health", label: "Health log", desc: "Water, meals, sleep", icon: "droplet" },
  { href: "/traces", label: "Traces", desc: "How Sunday reached its answers", icon: "activity" },
] as const;

export default function SettingsPage() {
  const supabase = useMemo(() => createClient(), []);
  const router = useRouter();

  const [email, setEmail] = useState<string | null>(null);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [showConfirm, setShowConfirm] = useState(false);
  const [cleared, setCleared] = useState(false);
  const [clearError, setClearError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const fetchUser = async () => {
      try {
        const { data: { user }, error } = await supabase.auth.getUser();
        if (cancelled) return;
        if (error || !user) {
          setEmailError("Could not load your email.");
          return;
        }
        setEmailError(null);
        setEmail(user.email ?? "");
      } catch {
        if (!cancelled) setEmailError("Could not load your email.");
      }
    };
    void fetchUser();
    return () => { cancelled = true; };
  }, [supabase]);

  const handleSignOut = async () => {
    await supabase.auth.signOut();
    router.push("/login");
  };

  const handleClearHistory = async () => {
    setLoading(true);
    setClearError(null);
    try {
      const { data: { user }, error: userError } = await supabase.auth.getUser();
      if (userError || !user) {
        setClearError("Could not clear chat history: not signed in.");
        return;
      }
      const { error } = await supabase
        .from("messages")
        .update({ is_deleted: true })
        .eq("user_id", user.id);
      if (error) {
        setClearError(`Could not clear chat history: ${error.message}`);
        return;
      }
      setCleared(true);
      setShowConfirm(false);
    } catch (e) {
      setClearError(
        e instanceof Error
          ? `Could not clear chat history: ${e.message}`
          : "Could not clear chat history.",
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="page">
      <header className="page-header">
        <h1 className="page-title">Settings</h1>
      </header>

      <div className="col settings-body">
        <section>
          <div className="section-head">
            <h2 className="t-xs muted settings-section-title">Account</h2>
          </div>
          <div className="card col gap-3">
            <div>
              <div className="label settings-account-label">Signed in as</div>
              {emailError ? (
                <p className="error-bar" role="alert">{emailError}</p>
              ) : (
                <div className="t-md settings-email">
                  {email === null ? "Loading…" : email || "No email on this account"}
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={() => void handleSignOut()}
              className="btn settings-signout"
            >
              Sign out
            </button>
          </div>
        </section>

        <section>
          <div className="section-head">
            <h2 className="t-xs muted settings-section-title">Tools</h2>
          </div>
          <div className="grouped-list">
            {TOOLS.map((t) => (
              <Link key={t.href} href={t.href} className="grouped-list-item tappable settings-tool">
                <span className="settings-tool-icon">
                  <Icon name={t.icon} size={20} />
                </span>
                <span className="settings-tool-body">
                  <span className="t-md settings-tool-label">{t.label}</span>
                  <span className="t-sm muted">{t.desc}</span>
                </span>
                <span className="settings-chevron">
                  <Icon name="chevron-right" size={18} />
                </span>
              </Link>
            ))}
          </div>
        </section>

        <SavedPlaces />

        <section>
          <div className="section-head">
            <h2 className="t-xs muted settings-section-title">Worker</h2>
          </div>
          <div className="card">
            <p className="t-sm muted">
              The worker runs in Docker on your Windows laptop and restarts
              itself. If Sunday stops answering, check that the laptop is on and
              Docker is running.
            </p>
          </div>
        </section>

        <section>
          <div className="section-head">
            <h2 className="t-xs settings-section-title settings-danger-title">Danger zone</h2>
          </div>
          <div className="card settings-danger-card col gap-3">
            {clearError && (
              <p className="error-bar" role="alert">{clearError}</p>
            )}
            {cleared ? (
              <p className="t-sm settings-ok">Chat history cleared.</p>
            ) : showConfirm ? (
              <div className="col gap-3">
                <p className="t-md">Are you sure? This cannot be undone.</p>
                <div className="row gap-3">
                  <button
                    type="button"
                    onClick={() => void handleClearHistory()}
                    disabled={loading}
                    className="btn btn-danger"
                  >
                    Confirm
                  </button>
                  <button
                    type="button"
                    onClick={() => { setClearError(null); setShowConfirm(false); }}
                    disabled={loading}
                    className="btn"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => { setClearError(null); setShowConfirm(true); }}
                className="btn settings-danger-btn"
              >
                Clear chat history
              </button>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
