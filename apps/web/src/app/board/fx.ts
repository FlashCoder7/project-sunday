// Currency box (PS-47). No React, no Supabase: the maths and the formatting are
// testable on their own.
//
// The worker stores each currency against USD (one row per pair) and derives the
// pairs between the others. Everything shown here is computed from the five USD
// rows, so every pair on screen is consistent with every other (convert A to B
// and back gives the number you started with), whichever currency is the start.

export const CURRENCIES = [
  { code: "OMR", country: "Oman" },
  { code: "USD", country: "USA" },
  { code: "INR", country: "India" },
  { code: "AUD", country: "Australia" },
  { code: "AED", country: "UAE" },
  { code: "SGD", country: "Singapore" },
] as const;

export type Code = (typeof CURRENCIES)[number]["code"];

/** Units of each currency per 1 USD. USD itself is 1. */
export type Rates = Partial<Record<Code, number>>;

const CODES: string[] = CURRENCIES.map((c) => c.code);

type Fetched = { fetched_at?: unknown; payload?: unknown };

type DirectRate = { quote: Code; rate: number };

/** One direct USD row, if it actually supplies a usable rate. Derived cross
    rows are ignored on purpose: every displayed pair is built from these. */
function directRate(item: { payload?: unknown }): DirectRate | null {
  const p = item.payload as Record<string, unknown> | undefined;
  if (!p || p.derived || p.base !== "USD") return null;
  const quote = String(p.quote ?? "").toUpperCase();
  const rate = Number(p.rate);
  if (!CODES.includes(quote) || !Number.isFinite(rate) || rate <= 0) return null;
  return { quote: quote as Code, rate };
}

/** The direct USD rows only; derived cross rows are ignored on purpose. */
export function ratesFromItems(items: { payload?: unknown }[]): Rates | null {
  const rates: Rates = { USD: 1 };
  for (const item of items) {
    const direct = directRate(item);
    if (direct) rates[direct.quote] = direct.rate;
  }
  // One currency besides the dollar is not a conversion table.
  return Object.keys(rates).length >= 3 ? rates : null;
}

/** Rates older than this are called stale on the tile and detail sheet. */
export const FX_STALE_AFTER_MS = 24 * 60 * 60 * 1000;

export type FxAge = {
  /** "as of 10:42" in local time, or empty when no usable timestamp exists. */
  asOf: string;
  stale: boolean;
  /** Clear warning when older than 24 hours; empty while fresh. */
  note: string;
};

/** The oldest fetched_at among the direct rows that supply rates. Every number
    on screen is built from those rows, so the oldest is the last time at which
    the whole table was known to be current. */
export function ratesFetchedAt(items: Fetched[]): string | null {
  let oldest: { iso: string; at: number } | null = null;
  for (const item of items) {
    if (!directRate(item)) continue;
    const raw = typeof item.fetched_at === "string" ? item.fetched_at.trim() : "";
    const at = raw ? new Date(raw).getTime() : NaN;
    if (!raw || !Number.isFinite(at)) continue;
    if (!oldest || at < oldest.at) oldest = { iso: raw, at };
  }
  return oldest?.iso ?? null;
}

/** Age label and stale decision for one fetch timestamp. Missing or unreadable
    timestamps show nothing rather than claiming the rates are fresh. */
export function fxAge(fetchedAt: string | null | undefined, now: number = Date.now()): FxAge {
  const raw = typeof fetchedAt === "string" ? fetchedAt.trim() : "";
  const at = raw ? new Date(raw).getTime() : NaN;
  if (!raw || !Number.isFinite(at)) return { asOf: "", stale: false, note: "" };
  const d = new Date(at);
  const clock = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  const stale = now - at > FX_STALE_AFTER_MS;
  return {
    asOf: `as of ${clock}`,
    stale,
    note: stale ? "Stale: fetched over 24 hours ago" : "",
  };
}

/** The display freshness of the rates built from these board rows. */
export function fxRatesAge(items: Fetched[], now: number = Date.now()): FxAge {
  return fxAge(ratesFetchedAt(items), now);
}

/** `amount` of `from`, in `to`. Null when either currency has no rate. */
export function convert(rates: Rates, from: Code, to: Code, amount = 1): number | null {
  const a = rates[from], b = rates[to];
  if (!a || !b || !Number.isFinite(amount)) return null;
  return (amount * b) / a;
}

/** Four significant digits for small numbers, two decimals for big ones, grouped.
    0.004149  3.6725  92.66  241.07  241,066.30 */
export function formatAmount(n: number | null): string {
  if (n === null || !Number.isFinite(n)) return "n/a";
  const abs = Math.abs(n);
  if (Number.isInteger(n)) return n.toLocaleString("en-US");
  if (abs >= 100) return n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (abs >= 1) return String(Number(n.toFixed(4)));
  if (abs === 0) return "0";
  return String(Number(n.toPrecision(4)));
}

/** "1 OMR = 241.07 INR" */
export function pairText(rates: Rates, from: Code, to: Code, amount = 1): string {
  return `${formatAmount(amount)} ${from} = ${formatAmount(convert(rates, from, to, amount))} ${to}`;
}

/** What the user typed in the amount box, as a number. Empty, junk and negatives
    fall back to 1 so the table never goes blank or shows nonsense. */
export function parseAmount(text: string): number {
  const n = Number(text.replace(/,/g, "").trim());
  return Number.isFinite(n) && n > 0 ? n : 1;
}

/** The owner's two yardsticks: every currency's worth in INR and in AUD. */
export const ANCHORS: Code[] = ["INR", "AUD"];

export type ReferenceRow = { code: Code; country: string; worth: Partial<Record<Code, number>> };

/** For 1 unit of each currency, what it is worth in each anchor. A currency is
    never compared with itself (INR in INR is just 1), and an anchor without a
    rate is left out. */
export function reference(rates: Rates, anchors: Code[] = ANCHORS): ReferenceRow[] {
  return available(rates).map((c) => {
    const worth: Partial<Record<Code, number>> = {};
    for (const a of anchors) {
      if (a === c.code) continue;
      const v = convert(rates, c.code, a);
      if (v !== null) worth[a] = v;
    }
    return { code: c.code, country: c.country, worth };
  });
}

export function available(rates: Rates): typeof CURRENCIES[number][] {
  return CURRENCIES.filter((c) => rates[c.code] !== undefined);
}
