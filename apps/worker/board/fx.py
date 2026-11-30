"""FX box (PS-17): OMR, USD, INR, AUD, AED, SGD against the US dollar.

Design: docs/design/board.md. Source research: docs/design/research.md §3.

Frankfurter is primary: no key, ECB rates once a working day, and all five
quotes come back in one call. open.er-api.com is the fallback: no key, but it
429-locks for 20 minutes after abuse and its free tier asks for an attribution
link, which is the row's url. If both fail this raises and the framework keeps
the last good rates with `last_error` set, which is what the tile shows as an
error dot.

One row per pair, keyed `USD/<quote>`, not one per date. The tile is a rate
table, not a history, and the upsert then lands on the same five rows every
cycle instead of adding five a day. `source` is the constant "FX" for the same
reason: a provider switch must not leave the previous provider's rows behind as
near-duplicates. Which provider answered is in the payload.

Nothing here is a model call, and the numbers are the only thing kept: no
article text, no links a human did not get from the source itself.
"""
from __future__ import annotations

import itertools
import math
from typing import Any

import httpx

from . import Item, register

SOURCE = "FX"
BOX_SLUG = "fx"

BASE = "USD"
QUOTES = ("OMR", "INR", "AUD", "AED", "SGD")

PRIMARY_URL = "https://api.frankfurter.dev/v2/rates?base=USD&quotes=OMR,INR,AUD,AED,SGD"
FALLBACK_URL = "https://open.er-api.com/v6/latest/USD"

#: Attribution: open.er-api.com's free tier asks for a link to the provider,
#: and Frankfurter asks for none. The detail sheet shows this url's host.
PRIMARY_SITE = "https://frankfurter.dev/"
FALLBACK_SITE = "https://www.exchangerate-api.com/"

#: ECB publishes once a working day. Six hours is the owner's floor for a daily
#: source and keeps the 15-minute job from asking more than four times a day.
MIN_INTERVAL_SECONDS = 6 * 60 * 60

_TIMEOUT_SECONDS = 12.0
_USER_AGENT = "ProjectSunday/1.0 (personal board)"


class FxUnavailable(RuntimeError):
    """Both providers failed. The message names both, so `last_error` says why."""


def _rate(value: Any) -> float | None:
    try:
        rate = float(value)
    except (TypeError, ValueError):
        return None
    return rate if math.isfinite(rate) and rate > 0 else None


def _title(base: str, quote: str, rate: float) -> str:
    """Four decimals with trailing zeros trimmed: 92.66, 3.6725, 0.3845."""
    text = f"{rate:.4f}".rstrip("0").rstrip(".")
    return f"1 {base} = {text or '0'} {quote}"


def _row(*, provider: str, site: str, base: str, quote: str, rate: float,
         date: str | None, derived: bool = False) -> Item:
    return Item(
        source=SOURCE,
        external_id=f"{base}/{quote}",
        title=_title(base, quote, rate),
        url=site,
        published_at=date,
        payload={
            "provider": provider,
            "base": base,
            "quote": quote,
            "rate": rate,
            "date": date,
            **({"derived": True, "via": BASE} if derived else {}),
        },
    )


def _crosses(direct: list[Item]) -> list[Item]:
    """The rates BETWEEN the five quote currencies, derived through USD.

    The owner wants rates between Oman, India, Australia, UAE and Singapore, not
    only each against the dollar. Each pair is stated with the stronger currency
    first ("1 OMR = 241 INR", never "1 INR = 0.004 OMR"), so every number on the
    tile is readable. Derived rows are marked in the payload; they inherit the
    provider, date and attribution of the direct rows they come from.
    """
    if not direct:
        return []
    rates = {i.payload["quote"]: i.payload["rate"] for i in direct}
    first = direct[0]
    crosses = []
    for a, b in itertools.combinations(QUOTES, 2):
        if a not in rates or b not in rates:
            continue
        strong, weak = (a, b) if rates[a] < rates[b] else (b, a)  # fewer per USD = stronger
        crosses.append(_row(
            provider=first.payload["provider"], site=first.url, base=strong, quote=weak,
            rate=rates[weak] / rates[strong], date=first.published_at, derived=True,
        ))
    return crosses


def _from_frankfurter(payload: Any, site: str) -> list[Item]:
    """The recorded shape: a list of {date, base, quote, rate} rows."""
    if not isinstance(payload, list):
        raise ValueError(f"expected a list of rates, got {type(payload).__name__}")

    items = []
    for entry in payload:
        if not isinstance(entry, dict):
            continue
        quote = str(entry.get("quote") or "").upper()
        if quote not in QUOTES:
            continue
        rate = _rate(entry.get("rate"))
        if rate is None:
            continue
        items.append(_row(
            provider="frankfurter",
            site=site,
            base=str(entry.get("base") or BASE).upper(),
            quote=quote,
            rate=rate,
            date=str(entry.get("date") or "") or None,
        ))
    return items


def _from_er_api(payload: Any, site: str) -> list[Item]:
    """The recorded shape: one object with every currency under `rates`."""
    if not isinstance(payload, dict):
        raise ValueError(f"expected an object, got {type(payload).__name__}")
    if payload.get("result") != "success":
        raise ValueError(f"result={payload.get('result')!r}")

    base = str(payload.get("base_code") or BASE).upper()
    rates = payload.get("rates")
    if not isinstance(rates, dict):
        raise ValueError("no rates object")

    date = payload.get("time_last_update_utc")
    date = str(date) if date else None

    items = []
    for quote in QUOTES:
        rate = _rate(rates.get(quote))
        if rate is None:
            continue
        items.append(_row(
            provider="open.er-api.com",
            site=site,
            base=base,
            quote=quote,
            rate=rate,
            date=date,
        ))
    return items


#: Tried in order. The first one that returns rates wins.
_PROVIDERS = (
    ("frankfurter", PRIMARY_URL, PRIMARY_SITE, _from_frankfurter),
    ("open.er-api.com", FALLBACK_URL, FALLBACK_SITE, _from_er_api),
)


async def _get_json(url: str, *, client: httpx.AsyncClient | None = None) -> Any:
    """GET and decode. `client` exists so a test can hand over its own transport."""
    if client is not None:
        res = await client.get(url)
    else:
        async with httpx.AsyncClient(
            timeout=_TIMEOUT_SECONDS,
            follow_redirects=True,
            headers={"User-Agent": _USER_AGENT},
        ) as hc:
            res = await hc.get(url)
    res.raise_for_status()
    return res.json()


async def _fetch(*, client: httpx.AsyncClient | None = None) -> list[Item]:
    problems: list[str] = []

    for name, url, site, parse in _PROVIDERS:
        try:
            items = parse(await _get_json(url, client=client), site)
            if not items:
                raise ValueError(
                    f"no rates for {', '.join(QUOTES)} in the response"
                )
            items = items + _crosses(items)
            print(f"[board] fx: {len(items)} rate(s) from {name}")
            return items
        except Exception as e:  # a dead provider is the next one's turn
            problems.append(f"{name}: {e}")

    raise FxUnavailable("; ".join(problems)[:400])


class _FxFetcher:
    """What the framework's `Fetcher` protocol wants: attributes plus fetch()."""

    SOURCE = SOURCE
    MIN_INTERVAL_SECONDS = MIN_INTERVAL_SECONDS

    async def fetch(self) -> list[Item]:
        return await _fetch()


FETCHER = _FxFetcher()
register(BOX_SLUG, FETCHER)
