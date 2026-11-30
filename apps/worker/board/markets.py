"""Watchlist prices (PS-19): Bharat Electronics and Tata Steel.

Design: docs/design/board.md §Watchlist. Source research:
docs/design/research.md §3.

Yahoo's chart endpoint is primary. The research is explicit about what it is:
undocumented, roughly fifteen minutes delayed, and a grey area — Yahoo's terms
bar automated access and sharing, so this is a single user's personal display,
polled lightly, and nothing here republishes or resells a quote. Alpha Vantage's
GLOBAL_QUOTE is the fallback: a free key with 25 requests a day, end-of-day
data, and India coverage that has not been proved. The owner puts
`ALPHAVANTAGE_API_KEY` in `apps/worker/.env` by hand; with no key the fallback
is skipped and says so, and the box still works on Yahoo alone.

If neither provider answers, this does not raise: it writes one row per symbol
that says "price unavailable". A tile with yesterday's number and an error dot
reads as a current price to anyone scanning it, which for money is worse than
saying plainly that there is no price. That overwrites the previous price row,
deliberately.

`source` is the constant "Market data" so both providers land on the same two
rows and a provider switch cannot leave duplicates behind; the provider that
answered is in the payload, and the url is that provider's page for the symbol,
which is also the attribution the free tiers ask for.

No model call, and no advice: the three-a-day stock ideas are PS-22's batched
summary, not this fetcher.
"""
from __future__ import annotations

import os
from datetime import datetime, timedelta, timezone
from typing import Any

import httpx

from . import Item, register

SOURCE = "Market data"
BOX_SLUG = "watchlist"

#: Prices are fifteen minutes delayed and the job ticks every fifteen minutes,
#: so this is the floor rather than a preference: two requests per cycle.
MIN_INTERVAL_SECONDS = 15 * 60

#: Outside NSE hours nothing changes, and Yahoo's terms bar automated access, so
#: it is asked rarely: a handful of times a day instead of 192. The owner's rule
#: was "during NSE hours, and once at the close". The tile keeps the last price
#: and its own timestamp, which is what "market closed, last close" is read from.
OFF_HOURS_INTERVAL_SECONDS = 6 * 60 * 60

#: The session is 09:15 to 15:30 IST, Monday to Friday. The window runs 09:00 to
#: 16:00 so the closing price is fetched after the bell, not before it.
#: shortcut: NSE holidays are not modelled, so a weekday holiday is polled like
#: a trading day (about 50 requests); add a holiday list if that ever matters.
_IST = timezone(timedelta(hours=5, minutes=30))
_OPEN, _CLOSE = (9, 0), (16, 0)


def _now() -> datetime:
    return datetime.now(timezone.utc)


def nse_open(now: datetime) -> bool:
    ist = now.astimezone(_IST)
    return ist.weekday() < 5 and _OPEN <= (ist.hour, ist.minute) < _CLOSE

#: (Yahoo symbol, the name on the tile, the company the row belongs to)
SYMBOLS = (
    ("BEL.NS", "BEL", "Bharat Electronics"),
    ("TATASTEEL.NS", "TATASTEEL", "Tata Steel"),
)

YAHOO_URL = "https://query1.finance.yahoo.com/v8/finance/chart/{symbol}?interval=1d&range=5d"
YAHOO_SITE = "https://finance.yahoo.com/quote/{symbol}/"
ALPHA_URL = "https://www.alphavantage.co/query?function=GLOBAL_QUOTE&symbol={symbol}&apikey={key}"
ALPHA_SITE = "https://www.alphavantage.co/query?function=GLOBAL_QUOTE&symbol={symbol}"

_TIMEOUT_SECONDS = 12.0
#: Yahoo's quote endpoints 403 a bare bot string; this is what the research's
#: live check used.
_USER_AGENT = "Mozilla/5.0 (compatible; ProjectSunday/1.0)"

_SIGNS = {"INR": "₹", "USD": "$", "AUD": "A$", "SGD": "S$", "AED": "AED ", "OMR": "OMR "}


class _Skipped(RuntimeError):
    """The fallback was not attempted: no key. Not a failure to report as one."""


def _num(value: Any) -> float | None:
    try:
        return float(value)
    except (TypeError, ValueError):
        return None


def _iso(epoch: Any) -> str | None:
    seconds = _num(epoch)
    if seconds is None or seconds <= 0:
        return None
    return datetime.fromtimestamp(seconds, tz=timezone.utc).isoformat()


def _title(name: str, price: float, percent: float | None, currency: str) -> str:
    """{name} ₹420.65 (+2.24%) — the number the owner reads first."""
    sign = _SIGNS.get(currency, f"{currency} " if currency else "")
    change = f" ({percent:+.2f}%)" if percent is not None else ""
    return f"{name} {sign}{price:,.2f}{change}"


async def _get_json(url: str, *, client: httpx.AsyncClient | None = None) -> Any:
    """`url` may carry the Alpha Vantage key, so it is never put in an error."""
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


async def _yahoo(symbol: str, *, client: httpx.AsyncClient | None = None) -> dict:
    data = await _get_json(YAHOO_URL.format(symbol=symbol), client=client)
    results = ((data or {}).get("chart") or {}).get("result") or []
    if not results:
        raise ValueError("no chart result")
    meta = results[0].get("meta") or {}

    price = _num(meta.get("regularMarketPrice"))
    if price is None:
        raise ValueError("no regularMarketPrice")

    previous = _num(meta.get("chartPreviousClose")) or _num(meta.get("previousClose"))
    percent = _num(meta.get("regularMarketChangePercent"))
    if percent is None and previous:
        percent = (price - previous) / previous * 100

    return {
        "provider": "Yahoo Finance",
        "url": YAHOO_SITE.format(symbol=symbol),
        "price": price,
        "previous_close": previous,
        "percent": percent,
        "currency": str(meta.get("currency") or ""),
        "time": _iso(meta.get("regularMarketTime")),
    }


async def _alpha_vantage(symbol: str, *, client: httpx.AsyncClient | None = None,
                         key: str | None = None) -> dict:
    key = (key if key is not None else os.environ.get("ALPHAVANTAGE_API_KEY") or "").strip()
    if not key:
        raise _Skipped("alpha vantage skipped: no ALPHAVANTAGE_API_KEY")

    bse = symbol.replace(".NS", ".BSE")
    try:
        data = await _get_json(ALPHA_URL.format(symbol=bse, key=key), client=client)
    except Exception as e:
        # The request url holds the key, so neither the url nor the exception's
        # own message (which httpx builds from the url) may escape. The status
        # code is enough to tell a bad key from a rate limit.
        status = getattr(getattr(e, "response", None), "status_code", None)
        detail = f"HTTP {status}" if status else type(e).__name__
        raise RuntimeError(f"alpha vantage request failed ({detail})") from None

    if not isinstance(data, dict):
        raise ValueError("not a quote object")
    if data.get("Information"):
        raise ValueError("alpha vantage rate limit")
    if data.get("Note"):
        raise ValueError("alpha vantage rate limit")
    if data.get("Error Message"):
        raise ValueError("alpha vantage refused the request")

    quote = data.get("Global Quote") or {}
    price = _num(quote.get("05. price"))
    if price is None:
        raise ValueError("no price in the quote")

    previous = _num(quote.get("08. previous close"))
    percent = None
    raw_percent = quote.get("10. change percent")
    if isinstance(raw_percent, str):
        percent = _num(raw_percent.strip().rstrip("%"))
    if percent is None and previous:
        percent = (price - previous) / previous * 100

    day = quote.get("07. latest trading day")
    return {
        "provider": "Alpha Vantage",
        "url": ALPHA_SITE.format(symbol=bse),
        "price": price,
        "previous_close": previous,
        "percent": percent,
        "currency": "INR",
        "time": f"{day}T00:00:00+00:00" if day else None,
    }


def _row(symbol: str, name: str, quote: dict) -> Item:
    return Item(
        source=SOURCE,
        external_id=symbol,
        title=_title(name, quote["price"], quote["percent"], quote["currency"]),
        url=quote["url"],
        published_at=quote["time"],
        payload={
            "symbol": symbol,
            "name": name,
            "price": quote["price"],
            "previous_close": quote["previous_close"],
            "change_percent": quote["percent"],
            "currency": quote["currency"],
            "provider": quote["provider"],
        },
    )


def _unavailable(symbol: str, name: str) -> Item:
    return Item(
        source=SOURCE,
        external_id=symbol,
        title=f"{name} — price unavailable",
        url=None,
        published_at=None,
        payload={"symbol": symbol, "name": name, "price": None, "provider": None},
    )


class _MarketsFetcher:
    SOURCE = SOURCE

    @property
    def MIN_INTERVAL_SECONDS(self) -> int:
        """Read by the framework on every call, so it follows the clock."""
        return MIN_INTERVAL_SECONDS if nse_open(_now()) else OFF_HOURS_INTERVAL_SECONDS

    async def fetch(self, *, client: httpx.AsyncClient | None = None,
                    key: str | None = None) -> list[Item]:
        items = []
        for symbol, name, _company in SYMBOLS:
            quote = None
            problems = []
            try:
                quote = await _yahoo(symbol, client=client)
            except Exception as e:
                problems.append(f"yahoo: {e}")

            if quote is None:
                try:
                    quote = await _alpha_vantage(symbol, client=client, key=key)
                except _Skipped as e:
                    problems.append(str(e))
                except Exception as e:
                    problems.append(f"alpha vantage: {e}")

            if quote is None:
                print(f"[board] watchlist: {name} price unavailable ({'; '.join(problems)})")
                items.append(_unavailable(symbol, name))
                continue

            items.append(_row(symbol, name, quote))
            print(f"[board] watchlist: {name} {quote['price']} from {quote['provider']}")

        return items


FETCHER = _MarketsFetcher()
register(BOX_SLUG, FETCHER)
