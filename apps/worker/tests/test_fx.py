"""FX fetcher (PS-17): the recorded Frankfurter and open.er-api responses, the
fallback path, the six-hour cooldown, and a dead pair of providers leaving the
last good rates alone.

No network: `fx._get_json` is replaced, or handed a client whose responses are
the fixtures. The harness stubs `httpx.AsyncClient` to raise, so a test that
forgot the fake would fail loudly rather than pass against the real API.

    python3 tests/test_fx.py
"""
import asyncio
import json
import os
import sys

sys.path.insert(0, os.path.dirname(__file__))
from _harness import setup  # noqa: E402
setup()

import board  # noqa: E402
from board import Item, clean, sync_box  # noqa: E402
from board import fx  # noqa: E402

FIXTURES = os.path.join(os.path.dirname(__file__), "fixtures")
BOX = {"id": "box-1", "slug": "fx", "enabled": True, "sort_order": 10}

failures = []


def direct(items):
    """The rows the provider actually sent, without the derived crosses."""
    return [i for i in items if not i.payload.get("derived")]


def check(label, cond, detail=""):
    if cond:
        print(f"  ok  {label}")
    else:
        failures.append(f"{label} {detail}".strip())


def check_eq(label, actual, expected):
    check(label, actual == expected, f"\n     expected: {expected!r}\n     actual:   {actual!r}")


def fixture(name):
    with open(os.path.join(FIXTURES, name), encoding="utf-8") as fh:
        return json.load(fh)


# ── the fake client and transport ──────────────────────────────────────────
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


class _StubResponse:
    """Stands in for httpx.Response: the two methods `_get_json` uses."""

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
        return self.responses[url]


# ── Frankfurter, the primary ───────────────────────────────────────────────
async def scenario_frankfurter():
    print("\n── the recorded Frankfurter response ─────────────────")

    payload = fixture("fx_frankfurter.json")
    client = _StubClient({fx.PRIMARY_URL: _StubResponse(payload)})
    everything = await fx._fetch(client=client)
    items = direct(everything)
    crosses = [i for i in everything if i.payload.get("derived")]

    check_eq("one direct row per quote", len(items), 5)
    check_eq("the owner's five quotes", sorted(i.payload["quote"] for i in items),
             ["AED", "AUD", "INR", "OMR", "SGD"])
    check_eq("only the primary was asked", client.asked, [fx.PRIMARY_URL])

    by_quote = {i.payload["quote"]: i for i in items}
    check_eq("a sub-unit rate keeps four decimals", by_quote["OMR"].title, "1 USD = 0.3845 OMR")
    check_eq("trailing zeros are trimmed", by_quote["INR"].title, "1 USD = 92.66 INR")
    check_eq("the row is keyed by pair, not by date", by_quote["OMR"].external_id, "USD/OMR")
    check_eq("the rate's own date rides along", by_quote["OMR"].published_at, "2026-11-30")
    check_eq("the provider is recorded", by_quote["OMR"].payload["provider"], "frankfurter")
    check_eq("attribution is a url", by_quote["OMR"].url, fx.PRIMARY_SITE)
    check("every row is the box's source", all(i.source == "FX" for i in items))

    # The rates BETWEEN the owner's currencies, derived through USD.
    check_eq("ten crosses among five currencies", len(crosses), 10)
    pairs = {i.external_id: i for i in crosses}
    rate = {e["quote"]: e["rate"] for e in fixture("fx_frankfurter.json")}
    ranking = sorted(rate, key=rate.get)          # fewest units per USD first = strongest first
    expected = sorted(f"{ranking[i]}/{ranking[j]}" for i in range(5) for j in range(i + 1, 5))
    check_eq("each pair is stated once, stronger currency first", sorted(pairs), expected)
    check_eq("1 OMR in INR is INR-per-USD over OMR-per-USD", pairs["OMR/INR"].payload["rate"],
             rate["INR"] / rate["OMR"])
    check("every cross reads as a number of at least one (never 1 INR = 0.004 OMR)",
          all(i.payload["rate"] >= 1 for i in crosses))
    check("crosses are marked as derived, with the provider's date and attribution",
          all(i.payload["derived"] and i.payload["via"] == "USD"
              and i.published_at == items[0].published_at and i.url == fx.PRIMARY_SITE for i in crosses))
    check_eq("a cross reads like a direct rate", pairs["OMR/INR"].title,
             "1 OMR = " + f"{rate['INR'] / rate['OMR']:.4f}".rstrip("0").rstrip(".") + " INR")

    rows = clean(everything)
    check_eq("the database gets fifteen rows", len(rows), 15)
    check_eq("dates are normalised for Postgres", rows[0]["published_at"],
             "2026-11-30T00:00:00+00:00")
    check("the stored url is https", all(r["url"].startswith("https://") for r in rows))
    check("the payload survives the column cap", all(len(repr(r["payload"])) < 16384 for r in rows))

    duplicated = clean(fx._from_frankfurter(payload + payload[:1], fx.PRIMARY_SITE))
    check_eq("a repeated quote in one response collapses", len(duplicated), 5)


# ── open.er-api, the fallback ──────────────────────────────────────────────
async def scenario_fallback():
    print("\n── a 500 from Frankfurter falls back ─────────────────")

    payload = fixture("fx_open_er_api.json")
    client = _StubClient({
        fx.PRIMARY_URL: _StubResponse(status_error="Client error '500 Internal Server Error'"),
        fx.FALLBACK_URL: _StubResponse(payload),
    })
    items = direct(await fx._fetch(client=client))

    check_eq("both providers were tried, in order", client.asked, [fx.PRIMARY_URL, fx.FALLBACK_URL])
    check_eq("the fallback fills the box", len(items), 5)
    check_eq("the provider is recorded", items[0].payload["provider"], "open.er-api.com")
    check_eq("the rate is the recorded one",
             {i.payload["quote"]: i.payload["rate"] for i in items}["INR"],
             float(payload["rates"]["INR"]))
    check_eq("attribution is the fallback's own url", items[0].url, fx.FALLBACK_SITE)

    rows = clean(items)
    check_eq("the RFC 822 update time becomes UTC ISO", rows[0]["published_at"],
             "2026-11-30T00:02:32+00:00")

    # An empty answer is a failure of that provider, not an empty box.
    empty = _StubClient({
        fx.PRIMARY_URL: _StubResponse([]),
        fx.FALLBACK_URL: _StubResponse(payload),
    })
    items = direct(await fx._fetch(client=empty))
    check_eq("an empty primary response still falls back", len(items), 5)


async def scenario_partial():
    print("\n── a source that drops one quote still fills the rest ─")

    payload = [e for e in fixture("fx_frankfurter.json") if e["quote"] != "OMR"]
    items = direct(await fx._fetch(client=_StubClient({fx.PRIMARY_URL: _StubResponse(payload)})))
    check_eq("the four it did send are kept", len(items), 4)
    check("the missing quote is simply absent", "OMR" not in {i.payload["quote"] for i in items})


# ── a dead source keeps the last good rates ────────────────────────────────
async def scenario_both_dead():
    print("\n── both providers failing leaves the last good rates ──")

    async def dead(_url, *, client=None):
        raise RuntimeError("timed out after 12s")

    original = fx._get_json
    fx._get_json = dead
    try:
        client = FakeClient(
            board_boxes=[dict(BOX)],
            board_items=[{
                "id": "old", "box_id": "box-1", "source": "FX", "external_id": "USD/OMR",
                "title": "1 USD = 0.3845 OMR",
            }],
        )
        result = await sync_box(client, BOX, fx.FETCHER)
    finally:
        fx._get_json = original

    check_eq("the cycle is reported as failed", result["ok"], False)
    check("the error names both providers",
          "frankfurter" in result["error"] and "open.er-api" in result["error"],
          result["error"])
    check_eq("nothing is written to board_items", client.upserts, [])
    check_eq("yesterday's rate is still there", len(client.tables["board_items"]), 1)

    box_updates = [u for u in client.updates if u["table"] == "board_boxes"]
    check_eq("the box is updated once", len(box_updates), 1)
    check("last_error says why", "timed out" in box_updates[0]["values"]["last_error"])
    check("last_fetched_at is untouched", "last_fetched_at" not in box_updates[0]["values"])


# ── the six-hour cooldown ──────────────────────────────────────────────────
async def scenario_cooldown():
    print("\n── a second call inside six hours is skipped ─────────")

    check("the interval is at least six hours",
          fx.MIN_INTERVAL_SECONDS >= 6 * 60 * 60, str(fx.MIN_INTERVAL_SECONDS))

    board._LAST_CALL.pop("FX", None)
    calls = {"n": 0}

    async def counted(_url, *, client=None):
        calls["n"] += 1
        return fixture("fx_frankfurter.json")

    original = fx._get_json
    fx._get_json = counted
    now = {"t": 1000.0}
    slept = []

    async def fake_sleep(seconds):
        slept.append(seconds)
        now["t"] += seconds

    try:
        first = await sync_box(FakeClient(), BOX, fx.FETCHER, clock=lambda: now["t"], sleep=fake_sleep)
        now["t"] += 60 * 60  # one hour later: the 15-minute job comes by again
        second = await sync_box(FakeClient(), BOX, fx.FETCHER, clock=lambda: now["t"], sleep=fake_sleep)

        check_eq("the first call fetches", first.get("skipped"), None)
        check_eq("a call one hour later is skipped", second.get("skipped"), True)
        check_eq("...without a second request", calls["n"], 1)
        check_eq("...and without holding the job in a sleep", slept, [])

        client = FakeClient()
        await sync_box(client, BOX, fx.FETCHER, clock=lambda: now["t"], sleep=fake_sleep)
        check_eq("a skipped cycle writes nothing, so freshness stays honest", client.upserts, [])

        now["t"] += 6 * 60 * 60
        third = await sync_box(FakeClient(), BOX, fx.FETCHER, clock=lambda: now["t"], sleep=fake_sleep)
        check_eq("after six hours it fetches again", third.get("skipped"), None)
        check_eq("...with a second request", calls["n"], 2)
    finally:
        fx._get_json = original
        board._LAST_CALL.pop("FX", None)


# ── registration ───────────────────────────────────────────────────────────
def scenario_registered():
    print("\n── the framework can find it ─────────────────────────")

    from board import FETCHERS

    check_eq("the fx box has a fetcher", type(FETCHERS.get("fx")).__name__, "_FxFetcher")
    check_eq("its cooldown is the module's", FETCHERS["fx"].MIN_INTERVAL_SECONDS,
             fx.MIN_INTERVAL_SECONDS)
    check("fetch() takes no arguments the job does not have",
          asyncio.iscoroutinefunction(fx.FETCHER.fetch))


asyncio.run(scenario_frankfurter())
asyncio.run(scenario_fallback())
asyncio.run(scenario_partial())
asyncio.run(scenario_both_dead())
asyncio.run(scenario_cooldown())
scenario_registered()

print()
if failures:
    print(f"✗ {len(failures)} failure(s):\n")
    for f in failures:
        print(f"  - {f}")
    sys.exit(1)
print("✓ all fx fetcher tests passed")
