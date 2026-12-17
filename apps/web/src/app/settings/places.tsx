"use client";

/**
 * Saved places — the fixed locations Sunday routes from.
 *
 * Without one of these marked default, `travel_directions` has no origin to
 * fall back on when the phone has not reported a recent position, so the model
 * stops and asks "where will you be coming from?" every time.
 *
 * Addresses are stored as text and geocoded by Google when a route is planned;
 * lat/lng stay null unless something else fills them in. One less API key in
 * the browser, and a typo shows up as a wrong route rather than a silent null.
 *
 * Styling comes from globals.css and settings.css; this file carries none.
 */

import { useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import Icon from "../components/Icon";
import "./settings.css";

type Place = {
  id: string;
  label: string;
  address: string;
  is_default: boolean;
};

function isPlace(x: unknown): x is Place {
  if (!x || typeof x !== "object") return false;
  const o = x as Record<string, unknown>;
  return (
    typeof o.id === "string" &&
    typeof o.label === "string" &&
    typeof o.address === "string" &&
    typeof o.is_default === "boolean"
  );
}


export default function SavedPlaces() {
  const supabase = useMemo(() => createClient(), []);
  const [places, setPlaces] = useState<Place[]>([]);
  const [label, setLabel] = useState("");
  const [address, setAddress] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  // Loader inside the effect: lifting it to a useCallback trips
  // react-hooks/set-state-in-effect, which cannot see past a call boundary.
  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      const { data, error: err } = await supabase
        .from("saved_places")
        .select("id, label, address, is_default")
        .order("is_default", { ascending: false })
        .order("label", { ascending: true });
      if (cancelled) return;
      if (err) {
        setError(err.message);
        return;
      }
      setPlaces((data ?? []).filter(isPlace));
    };
    void load().catch((e: unknown) => {
      if (cancelled) return;
      setError(e instanceof Error ? e.message : "Could not load places.");
    });
    return () => {
      cancelled = true;
    };
  }, [supabase, reloadKey]);

  const refresh = () => setReloadKey((k) => k + 1);

  const add = async () => {
    if (!label.trim() || !address.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error("Not signed in");
      const { error: err } = await supabase.from("saved_places").insert({
        user_id: user.id,
        label: label.trim(),
        address: address.trim(),
        // First place added becomes the default, so a single entry is enough
        // to make routing work without a second deliberate step.
        is_default: places.length === 0,
      });
      if (err) throw err;
      setLabel("");
      setAddress("");
      refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save that place.");
    } finally {
      setBusy(false);
    }
  };

  const makeDefault = async (id: string) => {
    setBusy(true);
    setError(null);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error("Not signed in");
      // Clear first: the schema has a partial unique index allowing one default
      // per user, so setting a second before clearing the first is rejected.
      await supabase
        .from("saved_places")
        .update({ is_default: false })
        .eq("user_id", user.id)
        .eq("is_default", true);
      const { error: err } = await supabase
        .from("saved_places")
        .update({ is_default: true })
        .eq("id", id);
      if (err) throw err;
      refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not change the default.");
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id: string) => {
    setBusy(true);
    setError(null);
    try {
      const { error: err } = await supabase.from("saved_places").delete().eq("id", id);
      if (err) throw err;
      refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not delete that place.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section>
      <div className="section-head">
        <h2 className="t-xs muted settings-section-title">Places</h2>
      </div>

      <div className="card col gap-4">
        <p className="t-sm muted places-intro">
          Where Sunday starts a journey from when you don&apos;t say. Your live
          position is used instead while it&apos;s recent; otherwise it falls
          back to the default below.
        </p>

        {places.length > 0 && (
          <div className="col gap-2">
            {places.map((p) => (
              <div key={p.id} className="places-row">
                <div className="places-body">
                  <div className="places-title">
                    <span className="places-label">{p.label}</span>
                    {p.is_default && (
                      <span className="chip chip-primary">Default</span>
                    )}
                  </div>
                  <div className="t-xs muted places-address">{p.address}</div>
                </div>

                {!p.is_default && (
                  <button
                    type="button"
                    onClick={() => void makeDefault(p.id)}
                    disabled={busy}
                    className="link-btn places-action"
                  >
                    Make default
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void remove(p.id)}
                  disabled={busy}
                  aria-label={`Delete ${p.label}`}
                  className="icon-btn places-remove"
                >
                  <Icon name="x" size={16} />
                </button>
              </div>
            ))}
          </div>
        )}

        <div className="places-form">
          <input
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="Label — home, work, gym"
            aria-label="Place label"
            className="field"
          />
          <input
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            placeholder="Address — 1 Example St, Sydney NSW 2000"
            aria-label="Place address"
            className="field"
          />
          <button
            type="button"
            onClick={() => void add()}
            disabled={busy || !label.trim() || !address.trim()}
            className="btn btn-primary places-add"
          >
            {places.length === 0 ? "Add and use as default" : "Add place"}
          </button>
        </div>

        {error && (
          <p className="error-bar" role="alert">
            {error}
          </p>
        )}
      </div>
    </section>
  );
}
