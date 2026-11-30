"""Watchlist prices (PS-19): the recorded Yahoo quotes, the Alpha Vantage
fallback, the no-key path, "price unavailable", and the fifteen-minute cooldown.

The Alpha Vantage response is Alpha Vantage's documented GLOBAL_QUOTE shape, not
a recorded one: no key is set on this laptop, so that path was never exercised
against the live API. Yahoo's fixtures are real responses, recorded 30/11.

No network: every request goes to a stub client. The harness stubs `httpx` to
raise, so a test that forgot the fake fails loudly.

    python3 tests/test_markets.py
"""
import asyncio
import json
import os
import sys

sys.path.insert(0, os.path.dirname(__file__))
from _harness import setup  # noqa: E402
setup()

import board  # noqa: E402
from board import clean, sync_box  # noqa: E402
from board import markets  # noqa: E402

FIXTURES = os.path.join(os.path.dirname(__file__), "fixtures", "markets")
BOX = {"id": "box-wl", "slug": "watchlist", "enabled": True, "sort_order": 20}

failures = []

# The cooldown follows the NSE clock, so the clock is pinned: a test must not pass
# or fail depending on when it runs. Monday 06:00 UTC is 11:30 in Mumbai.
from datetime import datetime, timezone  # noqa: E402
TRADING = datetime(2026, 11, 30, 6, 0, tzinfo=timezone.utc)
markets._now = lambda: TRADING


def check(label, cond, detail=""):
    if cond:
        print(f"  ok  {label}")
    else:
        failures.append(f"{label} {detail}".strip())


def check_eq(label, actual, expected):
    check(label, actual == expected, f"\n     expected: {expected!r}\n     actual:   {actual!r}")


def fixture(name):
    with open(os.path.join(FIXTURES, f"{name}.json"), encoding="utf-8") as fh:
        return json.load(fh)


def yahoo_url(symbol):
    return markets.YAHOO_URL.format(symbol=symbol)


def alpha_url(symbol):
    """Alpha Vantage is asked for the BSE listing of an NSE symbol."""
    return markets.ALPHA_URL.format(symbol=symbol.replace(".NS", ".BSE"), key="test-key")


class _StubResponse:
    def __init__(self, payload=None, status_error=None):
        self._payload = payload
        self._status_error = status_error

    def raise_for_status(self):
        if self._status_error:
            raise RuntimeError(self._status_error)

    def json(self):
        return self._payload


class _StubClient:
    def __init__(self, responses):
        self.responses = responses
        self.asked = []

    async def get(self, url):
        self.asked.append(url)
        if url not in self.responses:
            raise AssertionError(f"unexpected request: {url}")
        answer = self.responses[url]
        if isinstance(answer, Exception):
            raise answer
        return answer


#: Alpha Vantage's documented GLOBAL_QUOTE response. Constructed, not recorded:
#: the owner has not put a key in apps/worker/.env yet.
ALPHA_QUOTE = {
    "Global Quote": {
        "01. symbol": "BEL.BSE",
        "02. open": "350.0000",
        "03. high": "355.0000",
        "04. low": "349.0000",
        "05. price": "352.4000",
        "06. volume": "1000000",
        "07. latest trading day": "2026-11-28",
        "08. previous close": "348.1000",
        "09. change": "4.3000",
        "10. change percent": "1.2350%",
    }
}


# ── Yahoo, the primary ─────────────────────────────────────────────────────
async def scenario_yahoo():
    print("\n── the recorded Yahoo quotes ────────────────────────")

    client = _StubClient({
        yahoo_url("BEL.NS"): _StubResponse(fixture("bel_ns")),
        yahoo_url("TATASTEEL.NS"): _StubResponse(fixture("tatasteel_ns")),
    })
    items = await markets.FETCHER.fetch(client=client, key="")

    check_eq("one row per symbol", len(items), 2)
    check_eq("in the owner's order", [i.external_id for i in items], ["BEL.NS", "TATASTEEL.NS"])

    bel = items[0]
    check_eq("the price and change as one line", bel.title, "BEL ₹420.65 (+2.24%)")
    check_eq("the symbol is the dedupe key", bel.external_id, "BEL.NS")
    check_eq("the url is the quote page", bel.url, "https://finance.yahoo.com/quote/BEL.NS/")
    check_eq("the provider is recorded", bel.payload["provider"], "Yahoo Finance")
    check_eq("the price rides in the payload", bel.payload["price"], 420.65)
    check_eq("so does yesterday's close", bel.payload["previous_close"], 395.8)
    check("the quote's own time is the published date",
          bel.published_at.startswith("2026-11-30T") and bel.published_at.endswith("+00:00"),
          bel.published_at)
    check_eq("the source is constant across providers", bel.source, "Market data")

    tata = items[1]
    check("Tata Steel's price is formatted", tata.title.startswith("TATASTEEL ₹164.98 ("), tata.title)
    check("its change is computed or taken from the quote",
          abs(tata.payload["change_percent"]) > 0.5, str(tata.payload["change_percent"]))

    rows = clean(items)
    check_eq("two rows reach the database", len(rows), 2)
    check("both urls are https", all(r["url"].startswith("https://") for r in rows))
    check_eq("a second cycle collapses onto the same rows", len(clean(items * 2)), 2)


def scenario_title():
    print("\n── the tile line ────────────────────────────────────")

    check_eq("a missing change has no brackets", markets._title("BEL", 352.4, None, "INR"),
             "BEL ₹352.40")
    check_eq("a fall is signed", markets._title("BEL", 352.4, -1.5, "INR"),
             "BEL ₹352.40 (-1.50%)")
    check_eq("a known currency uses its sign",
             markets._title("BEL", 10.0, 0.0, "USD"), "BEL $10.00 (+0.00%)")
    check_eq("thousands are grouped", markets._title("BEL", 12345.678, None, "INR"),
             "BEL ₹12,345.68")


# ── Alpha Vantage, the fallback ────────────────────────────────────────────
async def scenario_alpha_fallback():
    print("\n── Yahoo down, Alpha Vantage answers ────────────────")

    client = _StubClient({
        yahoo_url("BEL.NS"): _StubResponse(status_error="500 Internal Server Error"),
        alpha_url("BEL.NS"): _StubResponse(ALPHA_QUOTE),
        yahoo_url("TATASTEEL.NS"): _StubResponse(fixture("tatasteel_ns")),
    })
    items = await markets.FETCHER.fetch(client=client, key="test-key")

    bel = items[0]
    check_eq("the fallback fills the row", bel.title, "BEL ₹352.40 (+1.24%)")
    check_eq("the provider is recorded", bel.payload["provider"], "Alpha Vantage")
    check_eq("the url is the BSE symbol", bel.url, markets.ALPHA_SITE.format(symbol="BEL.BSE"))
    check_eq("the trading day is the published date", bel.published_at, "2026-11-28T00:00:00+00:00")
    check_eq("the symbol stays the NSE one", bel.external_id, "BEL.NS")
    check_eq("Tata Steel stayed on Yahoo", items[1].payload["provider"], "Yahoo Finance")
    check("Alpha Vantage was asked once, for BEL only",
          [u for u in client.asked if "alphavantage" in u] == [alpha_url("BEL.NS")])


async def scenario_no_key():
    print("\n── no key: the fallback is skipped, not failed ──────")

    saved = os.environ.pop("ALPHAVANTAGE_API_KEY", None)
    try:
        try:
            await markets._alpha_vantage("BEL.NS", client=_StubClient({}), key="")
        except markets._Skipped as e:
            check("it says which variable is missing", "ALPHAVANTAGE_API_KEY" in str(e), str(e))
        else:
            check("it says which variable is missing", False)

        client = _StubClient({
            yahoo_url("BEL.NS"): _StubResponse(status_error="timed out"),
            yahoo_url("TATASTEEL.NS"): _StubResponse(fixture("tatasteel_ns")),
        })
        items = await markets.FETCHER.fetch(client=client, key=None)

        check_eq("the unquoted symbol still gets a row", len(items), 2)
        check_eq("which says so plainly", items[0].title, "BEL — price unavailable")
        check_eq("with no price", items[0].payload["price"], None)
        check_eq("and no provider", items[0].payload["provider"], None)
        check_eq("the other symbol is unaffected", items[1].payload["provider"], "Yahoo Finance")
        check("Alpha Vantage was never asked", not any("alphavantage" in u for u in client.asked))
    finally:
        if saved is not None:
            os.environ["ALPHAVANTAGE_API_KEY"] = saved


# ── both providers down ────────────────────────────────────────────────────
async def scenario_both_down():
    print("\n── both providers down: no price, said plainly ──────")

    client = _StubClient({
        yahoo_url("BEL.NS"): _StubResponse(status_error="503"),
        yahoo_url("TATASTEEL.NS"): _StubResponse(status_error="503"),
        alpha_url("BEL.NS"): _StubResponse(status_error="503"),
        alpha_url("TATASTEEL.NS"): _StubResponse(status_error="503"),
    })
    items = await markets.FETCHER.fetch(client=client, key="test-key")

    check_eq("a row for each symbol", len(items), 2)
    check_eq("both say unavailable", [i.title for i in items],
             ["BEL — price unavailable", "TATASTEEL — price unavailable"])

    # Through the framework, so this is what the tile would actually read.
    sync_client = FakeClient(board_boxes=[dict(BOX)])
    result = await sync_box(sync_client, BOX, markets.FETCHER)
    check_eq("the cycle is still a success, because the box was filled", result["ok"], True)
    check_eq("two rows are written", len(sync_client.upserts[0]["rows"]), 2)
    check_eq("the tile's lead line is the honest one",
             sync_client.upserts[0]["rows"][0]["title"], "BEL — price unavailable")


async def scenario_key_not_leaked():
    print("\n── the api key never reaches an error message ───────")

    client = _StubClient({alpha_url("BEL.NS"): _StubResponse(status_error="401 Unauthorized")})
    try:
        await markets._alpha_vantage("BEL.NS", client=client, key="test-key")
    except RuntimeError as e:
        check("the failure names no key", "test-key" not in str(e), str(e))
        check("but does say what happened", "alpha vantage" in str(e), str(e))
    else:
        check("the failure names no key", False)


async def scenario_bad_payloads():
    print("\n── a broken quote is a failure, not a zero ──────────")

    for payload, label in (
        ({"chart": {"result": [], "error": {"code": "Not Found"}}}, "no result"),
        ({"chart": {"result": [{"meta": {}}]}}, "no price"),
        ({}, "not a quote at all"),
    ):
        client = _StubClient({yahoo_url("BEL.NS"): _StubResponse(payload)})
        try:
            await markets._yahoo("BEL.NS", client=client)
        except ValueError:
            check(f"{label}: rejected", True)
        else:
            check(f"{label}: rejected", False)


# ── the cooldown ───────────────────────────────────────────────────────────
async def scenario_cooldown():
    print("\n── the fifteen-minute cooldown ──────────────────────")

    check_eq("prices wait fifteen minutes", markets.MIN_INTERVAL_SECONDS, 900)

    board._LAST_CALL.pop(markets.SOURCE, None)
    calls = {"n": 0}

    async def counted(_url, *, client=None):
        calls["n"] += 1
        return fixture("bel_ns")

    original = markets._get_json
    markets._get_json = counted
    now = {"t": 100.0}
    slept = []

    async def fake_sleep(seconds):
        slept.append(seconds)
        now["t"] += seconds

    try:
        first = await sync_box(FakeClient(), BOX, markets.FETCHER, clock=lambda: now["t"], sleep=fake_sleep)
        check_eq("the first cycle fetches", (first.get("skipped"), calls["n"]), (None, 2))
        now["t"] += 14 * 60
        second = await sync_box(FakeClient(), BOX, markets.FETCHER, clock=lambda: now["t"], sleep=fake_sleep)
        check_eq("a tick at 14 minutes is skipped", second.get("skipped"), True)
        check_eq("...with no requests", calls["n"], 2)
        check_eq("...and no sleep", slept, [])
        now["t"] += 2 * 60
        third = await sync_box(FakeClient(), BOX, markets.FETCHER, clock=lambda: now["t"], sleep=fake_sleep)
        check_eq("at 16 minutes it fetches again", (third.get("skipped"), calls["n"] > 2), (None, True))
    finally:
        markets._get_json = original
        board._LAST_CALL.pop(markets.SOURCE, None)


def scenario_market_hours():
    print("\n── prices are polled in NSE hours and rarely outside ─")

    def at(y, m, d, hh, mm):
        return datetime(y, m, d, hh, mm, tzinfo=timezone.utc)

    # NSE session 09:15-15:30 IST; window 09:00-16:00 IST = 03:30-10:30 UTC.
    cases = [
        ("Monday 11:30 IST", at(2026, 11, 30, 6, 0), True),
        ("Monday 09:00 IST, the window opens", at(2026, 11, 30, 3, 30), True),
        ("Monday 15:59 IST, the last minute", at(2026, 11, 30, 10, 29), True),
        ("Monday 16:00 IST, closed", at(2026, 11, 30, 10, 30), False),
        ("Monday 08:59 IST, not yet", at(2026, 11, 30, 3, 29), False),
        ("Monday 02:00 IST, overnight", at(2026, 11, 29, 20, 30), False),
        ("Saturday midday", at(2026, 11, 28, 6, 0), False),
        ("Sunday midday", at(2026, 11, 29, 6, 0), False),
        ("Friday 15:00 IST", at(2026, 12, 4, 9, 30), True),
    ]
    original = markets._now
    try:
        for label, when, expected in cases:
            markets._now = lambda w=when: w
            check_eq(f"{label}: open={expected}", markets.nse_open(when), expected)
            check_eq(f"{label}: interval", markets.FETCHER.MIN_INTERVAL_SECONDS,
                     markets.MIN_INTERVAL_SECONDS if expected else markets.OFF_HOURS_INTERVAL_SECONDS)
    finally:
        markets._now = original

    # What it saves: requests a day to a source whose terms bar automated access.
    ticks_per_day = 24 * 60 // 15
    open_ticks = sum(1 for k in range(ticks_per_day)
                     if markets.nse_open(datetime(2026, 11, 30, 0, 0, tzinfo=timezone.utc) + __import__("datetime").timedelta(minutes=15 * k)))
    check("a weekday asks Yahoo for about a quarter of the old 96 cycles a day", open_ticks <= 28, str(open_ticks))


def scenario_registration():
    print("\n── the framework can find it ─────────────────────────")

    from board import FETCHERS

    check_eq("the watchlist box has a fetcher", type(FETCHERS.get("watchlist")).__name__, "_MarketsFetcher")
    check_eq("with the price cooldown", FETCHERS["watchlist"].MIN_INTERVAL_SECONDS, 900)


# ── the fake client ────────────────────────────────────────────────────────
class _Resp:
    def __init__(self, data):
        self.data = data


class FakeTable:
    def __init__(self, db, name):
        self.db = db
        self.name = name
        self.filters = {}
        self._wrote = False

    def select(self, *_cols):
        return self

    def eq(self, key, value):
        self.filters[key] = value
        return self

    def order(self, *_a, **_k):
        return self

    def maybe_single(self):
        return self

    def upsert(self, rows, on_conflict=None):
        self.db.setdefault("upserts", []).append(
            {"table": self.name, "rows": list(rows), "on_conflict": on_conflict}
        )
        self._wrote = True
        return self

    def update(self, values):
        self.db.setdefault("updates", []).append(
            {"table": self.name, "values": dict(values), "filters": dict(self.filters)}
        )
        self._wrote = True
        return self

    def execute(self):
        if self._wrote:
            return _Resp(None)
        rows = list(self.db.get(self.name, []))
        for key, value in self.filters.items():
            rows = [r for r in rows if r.get(key) == value]
        return _Resp(rows)


class FakeClient:
    def __init__(self, **tables):
        self.tables = {name: list(rows) for name, rows in tables.items()}

    def table(self, name):
        return FakeTable(self.tables, name)

    @property
    def upserts(self):
        return self.tables.get("upserts", [])

    @property
    def updates(self):
        return self.tables.get("updates", [])


asyncio.run(scenario_yahoo())
scenario_title()
asyncio.run(scenario_alpha_fallback())
asyncio.run(scenario_no_key())
asyncio.run(scenario_both_down())
asyncio.run(scenario_key_not_leaked())
asyncio.run(scenario_bad_payloads())
asyncio.run(scenario_cooldown())
scenario_market_hours()
scenario_registration()

print()
if failures:
    print(f"✗ {len(failures)} failure(s):\n")
    for f in failures:
        print(f"  - {f}")
    sys.exit(1)
print("✓ all watchlist price tests passed")
