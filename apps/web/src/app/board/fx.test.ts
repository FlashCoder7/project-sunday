// Run: node --test src/app/board/fx.test.ts   (Node 22+)
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  available,
  convert,
  formatAmount,
  FX_STALE_AFTER_MS,
  fxAge,
  fxRatesAge,
  pairText,
  parseAmount,
  ratesFetchedAt,
  ratesFromItems,
  reference,
} from "./fx.ts";

const row = (quote: string, rate: number, extra: Record<string, unknown> = {}) => ({ payload: { base: "USD", quote, rate, ...extra } });
const ITEMS = [row("OMR", 0.3845), row("INR", 92.66), row("AUD", 1.5039), row("AED", 3.6725), row("SGD", 1.2897),
  // a derived cross row must never feed the maths
  { payload: { base: "OMR", quote: "INR", rate: 999, derived: true } }];

test("rates come from the five direct USD rows and ignore derived ones", () => {
  const r = ratesFromItems(ITEMS)!;
  assert.deepEqual(Object.keys(r).sort(), ["AED", "AUD", "INR", "OMR", "SGD", "USD"]);
  assert.equal(r.USD, 1);
  assert.equal(r.INR, 92.66);
});

test("too little data is not a table", () => {
  assert.equal(ratesFromItems([]), null);
  assert.equal(ratesFromItems([row("INR", 92.66)]), null);
  assert.equal(ratesFromItems([row("INR", -1), row("OMR", 0), row("AUD", NaN)]), null);
  assert.equal(ratesFromItems([{ payload: undefined }, {}]), null);
});

test("a missing currency is dropped, the rest still work", () => {
  const r = ratesFromItems(ITEMS.filter((i) => (i.payload as { quote: string }).quote !== "OMR"))!;
  assert.equal(available(r).some((c) => c.code === "OMR"), false);
  assert.equal(convert(r, "OMR", "INR"), null);
  assert.ok(convert(r, "INR", "AED")! > 0);
});

test("conversion goes through USD and is consistent both ways", () => {
  const r = ratesFromItems(ITEMS)!;
  assert.equal(convert(r, "USD", "AED"), 3.6725);
  const omrInr = convert(r, "OMR", "INR")!;
  assert.ok(Math.abs(omrInr - 92.66 / 0.3845) < 1e-9);
  for (const a of ["OMR", "USD", "INR", "AUD", "AED", "SGD"] as const)
    for (const b of ["OMR", "USD", "INR", "AUD", "AED", "SGD"] as const)
      assert.ok(Math.abs(convert(r, a, b)! * convert(r, b, a)! - 1) < 1e-9, `${a}/${b}`);
  assert.ok(Math.abs(convert(r, "OMR", "OMR")! - 1) < 1e-12);
});

test("an amount scales the answer", () => {
  const r = ratesFromItems(ITEMS)!;
  assert.ok(Math.abs(convert(r, "AED", "INR", 100)! - 100 * convert(r, "AED", "INR")!) < 1e-9);
  assert.equal(convert(r, "AED", "INR", NaN), null);
});

test("numbers read well at every size", () => {
  assert.equal(formatAmount(0.004149), "0.004149");
  assert.equal(formatAmount(0.3845), "0.3845");
  assert.equal(formatAmount(1.50394), "1.5039");
  assert.equal(formatAmount(3.6725), "3.6725");
  assert.equal(formatAmount(92.66), "92.66");
  assert.equal(formatAmount(240.9856), "240.99");
  assert.equal(formatAmount(241066.3), "241,066.30");
  assert.equal(formatAmount(1), "1");
  assert.equal(formatAmount(100), "100");
  assert.equal(formatAmount(25000), "25,000");
  assert.equal(formatAmount(0), "0");
  assert.equal(formatAmount(null), "n/a");
  assert.equal(formatAmount(Infinity), "n/a");
});

test("a pair reads as a sentence", () => {
  const r = ratesFromItems(ITEMS)!;
  assert.equal(pairText(r, "USD", "AED"), "1 USD = 3.6725 AED");
  assert.equal(pairText(r, "USD", "AED", 100), "100 USD = 367.25 AED");
});

test("the INR and AUD reference: 1 unit of each currency, in both", () => {
  const r = ratesFromItems(ITEMS)!;
  const rows = reference(r);
  assert.deepEqual(rows.map((x) => x.code).sort(), ["AED", "AUD", "INR", "OMR", "SGD", "USD"]);
  const omr = rows.find((x) => x.code === "OMR")!;
  assert.ok(Math.abs(omr.worth.INR! - 92.66 / 0.3845) < 1e-9);
  assert.ok(Math.abs(omr.worth.AUD! - 1.5039 / 0.3845) < 1e-9);
  const inr = rows.find((x) => x.code === "INR")!;
  assert.equal(inr.worth.INR, undefined, "INR is not compared with itself");
  assert.ok(Math.abs(inr.worth.AUD! - 1.5039 / 92.66) < 1e-12);
  const aud = rows.find((x) => x.code === "AUD")!;
  assert.equal(aud.worth.AUD, undefined);
});

test("the reference leaves out an anchor that has no rate", () => {
  const r = ratesFromItems(ITEMS.filter((i) => (i.payload as { quote: string }).quote !== "AUD"))!;
  const omr = reference(r).find((x) => x.code === "OMR")!;
  assert.equal(omr.worth.AUD, undefined);
  assert.ok(omr.worth.INR! > 0);
});

test("typed amounts: junk never blanks the table", () => {
  assert.equal(parseAmount("250"), 250);
  assert.equal(parseAmount("1,250.5"), 1250.5);
  assert.equal(parseAmount(""), 1);
  assert.equal(parseAmount("abc"), 1);
  assert.equal(parseAmount("-5"), 1);
  assert.equal(parseAmount("0"), 1);
});

test("rates show the local time they were fetched, padded to HH:MM", () => {
  const items = ITEMS.map((item) => ({ ...item, fetched_at: "2026-12-18T10:42:00" }));
  const age = fxRatesAge(items, new Date("2026-12-18T10:45:00").getTime());
  assert.equal(age.asOf, "as of 10:42");
  assert.equal(age.stale, false);
  assert.equal(age.note, "");
  assert.equal(fxAge("2026-12-18T00:05:00", Date.now()).asOf, "as of 00:05");
});

test("rates go stale only after 24 hours", () => {
  const fetched = "2026-12-18T10:42:00";
  const at = new Date(fetched).getTime();
  assert.equal(fxAge(fetched, at + FX_STALE_AFTER_MS).stale, false, "exactly 24 h is not older than 24 h");
  const stale = fxAge(fetched, at + FX_STALE_AFTER_MS + 1);
  assert.equal(stale.stale, true);
  assert.equal(stale.asOf, "as of 10:42");
  assert.match(stale.note, /Stale/);
  assert.match(stale.note, /24 hours/);
});

test("the oldest direct rate decides the as-of time; derived rows do not count", () => {
  const older = ITEMS.map((item) => ({ ...item, fetched_at: "2026-12-18T10:42:00" }));
  older[1] = { ...older[1], fetched_at: "2026-12-17T09:05:00" };
  older[5] = { ...older[5], fetched_at: "2020-01-01T01:01:00" };
  assert.equal(ratesFetchedAt(older), "2026-12-17T09:05:00");
  const age = fxRatesAge(older, new Date("2026-12-18T10:45:00").getTime());
  assert.equal(age.asOf, "as of 09:05");
  assert.equal(age.stale, true);
});

test("missing or unreadable fetch times show nothing, never an invalid date", () => {
  assert.equal(ratesFetchedAt(ITEMS), null);
  assert.deepEqual(fxAge(null, 0), { asOf: "", stale: false, note: "" });
  assert.deepEqual(fxAge("not a date", 0), { asOf: "", stale: false, note: "" });
  assert.deepEqual(fxRatesAge(ITEMS.map((item) => ({ ...item, fetched_at: "bad" })), 0), {
    asOf: "",
    stale: false,
    note: "",
  });
});
