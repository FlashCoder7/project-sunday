"use client";
/* The currency box: a tile that shows every currency at a glance, and a detail
   view built for learning the relationships between them. Everything is
   calculated from the stored USD rates (see ./fx.ts). */
import { useState } from "react";
import { safeHttps, hostOf, type Item } from "./board";
import {
  CURRENCIES, available, convert, formatAmount, parseAmount, type Code, type Rates,
} from "./fx";
import "./fx.css";

/** In the tile: "1 USD =" and the other five. */
export function FxTileBody({ rates }: { rates: Rates }) {
  const others = available(rates).filter((c) => c.code !== "USD");
  return (
    <span className="fx-mini">
      <span className="fx-mini-head">1 USD =</span>
      <span className="fx-mini-grid">
        {others.map((c) => (
          <span key={c.code}>
            <i>{c.code}</i>
            <b>{formatAmount(rates[c.code] ?? null)}</b>
          </span>
        ))}
      </span>
    </span>
  );
}

export function FxDetail({ rates, items }: { rates: Rates; items: Item[] }) {
  const list = available(rates);
  const [from, setFrom] = useState<Code>(rates.USD ? "USD" : list[0].code);
  const [text, setText] = useState("1");
  const amount = parseAmount(text);
  const others = list.filter((c) => c.code !== from);

  const direct = items.find((i) => !(i.payload as Record<string, unknown> | undefined)?.derived);
  const meta = (direct?.payload ?? {}) as Record<string, unknown>;
  const href = safeHttps(direct?.url ?? null);

  return (
    <div className="fx">
      <div>
        <div className="label" style={{ marginBottom: "var(--space-2)" }}>Convert from</div>
        <div className="fx-chips" role="radiogroup" aria-label="Convert from">
          {CURRENCIES.map((c) => (
            <button
              key={c.code}
              role="radio"
              aria-checked={from === c.code}
              aria-label={`${c.code}, ${c.country}`}
              disabled={rates[c.code] === undefined}
              className="fx-chip"
              onClick={() => setFrom(c.code)}
            >
              {c.code}
            </button>
          ))}
        </div>
        <p className="fx-legend">
          {CURRENCIES.map((c) => (
            <span key={c.code}><b>{c.code}</b> {c.country}</span>
          ))}
        </p>
      </div>

      <label className="fx-amount">
        <span className="label">Amount in {from}</span>
        <input
          className="field"
          inputMode="decimal"
          value={text}
          onChange={(e) => setText(e.target.value)}
          aria-label={`Amount in ${from}`}
        />
      </label>

      <ul className="fx-list" aria-label={`${formatAmount(amount)} ${from} in the other currencies`}>
        {others.map((c) => (
          <li key={c.code} className="fx-row">
            <span className="fx-code">{c.code}</span>
            <span className="fx-val">{formatAmount(convert(rates, from, c.code, amount))}</span>
            <span className="fx-country">{c.country}</span>
            <span className="fx-inv">1 {c.code} = {formatAmount(convert(rates, c.code, from))} {from}</span>
          </li>
        ))}
      </ul>

      <details className="fx-all">
        <summary>All pairs</summary>
        <p className="fx-note">Read across: 1 of the row currency = this many of the column currency. Swipe sideways to see every column.</p>
        <div className="scroll-x">
          <table className="fx-table">
            <thead>
              <tr>
                <th scope="col"><span className="sr-only">From</span></th>
                {list.map((c) => <th key={c.code} scope="col">{c.code}</th>)}
              </tr>
            </thead>
            <tbody>
              {list.map((r) => (
                <tr key={r.code} className={r.code === from ? "fx-from" : undefined}>
                  <th scope="row">{r.code}</th>
                  {list.map((c) =>
                    r.code === c.code ? (
                      <td key={c.code} className="fx-self">–</td>
                    ) : (
                      <td key={c.code}>{formatAmount(convert(rates, r.code, c.code))}</td>
                    )
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>

      <p className="label" style={{ lineHeight: 1.5 }}>
        Rates against the US dollar from {String(meta.provider ?? "the provider")}
        {meta.date ? `, dated ${String(meta.date)}` : ""}
        {href && (
          <>
            {" ("}
            <a href={href} target="_blank" rel="noopener noreferrer" style={{ color: "var(--color-primary)" }}>
              {hostOf(href)}
            </a>
            {")"}
          </>
        )}
        . Pairs between the other currencies are calculated through the dollar. They update once each working day.
      </p>
    </div>
  );
}
