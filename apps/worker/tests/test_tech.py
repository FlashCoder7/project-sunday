"""Tech box (PS-20): the recorded feeds, the shared XML guards, a dead feed
inside a live box, a whole box down, publisher names and the six-hour cooldown.

No network: every request is served from a committed fixture. The harness stubs
`httpx.AsyncClient` to raise, so a test that forgot the fake fails loudly.

    python3 tests/test_tech.py
"""
import asyncio
import os
import sys

sys.path.insert(0, os.path.dirname(__file__))
from _harness import setup  # noqa: E402
setup()

import board  # noqa: E402
from board import clean, sync_box  # noqa: E402
from board import tech  # noqa: E402

FIXTURES = os.path.join(os.path.dirname(__file__), "fixtures", "tech")

failures = []


def check(label, cond, detail=""):
    if cond:
        print(f"  ok  {label}")
    else:
        failures.append(f"{label} {detail}".strip())


def check_eq(label, actual, expected):
    check(label, actual == expected, f"\n     expected: {expected!r}\n     actual:   {actual!r}")


def fixture(name):
    with open(os.path.join(FIXTURES, f"{name}.xml"), encoding="utf-8") as fh:
        return fh.read()


class _StubResponse:
    def __init__(self, text, status_error=None, content=None):
        self.text = text
        self.content = content if content is not None else text.encode()
        self._status_error = status_error

    def raise_for_status(self):
        if self._status_error:
            raise RuntimeError(self._status_error)


class _StubClient:
    """url -> a response, or an exception to raise."""

    def __init__(self, responses):
        self.responses = responses
        self.asked = []

    async def get(self, url):
        self.asked.append(url)
        answer = self.responses[url]
        if isinstance(answer, Exception):
            raise answer
        return answer


def all_feeds():
    """Every recorded feed, in the order the fetcher asks for them."""
    return {url: _StubResponse(fixture(name)) for name, url in FIXTURES_BY_URL.items()}


FIXTURES_BY_URL = {
    "tech_ieee_spectrum": tech.FEEDS[0],
    "tech_mit_technology_review": tech.FEEDS[1],
    "tech_semiengineering": tech.FEEDS[2],
    "tech_embedded": tech.FEEDS[3],
    "tech_electrive": tech.FEEDS[4],
    "tech_insideevs": tech.FEEDS[5],
}


# ── the recorded feeds ─────────────────────────────────────────────────────
def scenario_recorded_feeds():
    print("\n── every recorded feed parses ───────────────────────")

    for name in sorted(FIXTURES_BY_URL):
        entries = tech._entries(fixture(name))
        check_eq(f"{name}: four entries", len(entries), 4)
        check(f"{name}: titles are plain text",
              all(e["title"] and "<" not in e["title"] for e in entries))
        check(f"{name}: links are https",
              all(e["link"].startswith("https://") for e in entries),
              str([e["link"] for e in entries if not e["link"].startswith("https://")][:2]))
        check(f"{name}: every entry has a date", all(e["date"] for e in entries))


def scenario_guards():
    print("\n── untrusted XML is refused, not expanded ───────────")

    bomb = (
        '<?xml version="1.0"?><!DOCTYPE rss [<!ENTITY a "ha">'
        '<!ENTITY b "&a;&a;&a;&a;&a;&a;&a;&a;">]>'
        '<rss><channel><item><title>&b;</title><link>https://x/1</link></item>'
        "</channel></rss>"
    )
    try:
        tech._entries(bomb)
    except ValueError as e:
        check("an entity-declaring feed is refused", "entit" in str(e).lower(), str(e))
    else:
        check("an entity-declaring feed is refused", False)

    check_eq("an html error page has no entries", tech._entries("<html><body>404</body></html>"), [])
    try:
        tech._entries("<rss><channel><item>unclosed")
    except ValueError as e:
        check("malformed xml raises rather than returning nonsense", "not a feed" in str(e))
    else:
        check("malformed xml raises rather than returning nonsense", False)

    huge = _StubResponse("<rss/>", content=b"x" * (tech.MAX_FEED_BYTES + 1))
    client = _StubClient({tech.FEEDS[0]: huge})
    try:
        asyncio.run(tech._get(tech.FEEDS[0], client=client))
    except ValueError as e:
        check("an oversized feed is refused", "bytes" in str(e), str(e))
    else:
        check("an oversized feed is refused", False)


def scenario_title_cleanup():
    print("\n── titles are one plain line ─────────────────────────")

    entries = tech._entries(
        '<?xml version="1.0"?><rss version="2.0"><channel><title>t</title>'
        "<item><title>&lt;b&gt;Quantum&lt;/b&gt; &amp; chips\n  in 2027</title>"
        "<link>https://example.com/a</link>"
        "<pubDate>Mon, 30 Nov 2026 05:00:00 GMT</pubDate></item>"
        "</channel></rss>"
    )
    check_eq("tags are stripped, entities decoded, whitespace collapsed",
             entries[0]["title"], "Quantum & chips in 2027")


# ── the fetch ──────────────────────────────────────────────────────────────
async def scenario_merges_feeds():
    print("\n── six feeds become one newest-first box ────────────")

    client = _StubClient(all_feeds())
    items = await tech.FETCHER.fetch(client=client)

    check_eq("every feed was asked once", len(client.asked), len(tech.FEEDS))
    check_eq("every recorded entry is kept", len(items), len(tech.FEEDS) * 4)

    dates = [board._iso_date(i.published_at) for i in items]
    check("newest first", dates == sorted(dates, reverse=True), str(dates[:3]))

    sources = sorted({i.source for i in items})
    check_eq("each headline names its publisher", sources,
             ["Electrive", "Embedded.com", "IEEE Spectrum", "InsideEVs",
              "MIT Technology Review", "Semiconductor Engineering"])
    check("no headline is labelled with the fetcher's own name",
          all(i.source != tech.SOURCE for i in items))
    check("every row records which feed it came from",
          all(i.payload["feed"] in tech.FEEDS for i in items))


async def scenario_one_dead_feed():
    print("\n── one dead feed does not cost the box ──────────────")

    responses = all_feeds()
    responses[tech.FEEDS[2]] = RuntimeError("500 Internal Server Error")
    items = await tech.FETCHER.fetch(client=_StubClient(responses))

    check_eq("the other five still fill the box", len(items), 5 * 4)
    check("nothing claims the dead publisher",
          all(i.source != "Semiconductor Engineering" for i in items))


async def scenario_whole_box_down():
    print("\n── a box with no working feed keeps its last good ───")

    client = _StubClient({url: RuntimeError("timed out") for url in tech.FEEDS})
    try:
        await tech.FETCHER.fetch(client=client)
    except RuntimeError as e:
        check("the box raises so the framework records it", "Tech feeds" in str(e), str(e))
    else:
        check("the box raises so the framework records it", False)

    async def dead(_url, *, client=None):
        raise RuntimeError("timed out after 12s")

    original = tech._get
    tech._get = dead
    try:
        box = {"id": "box-tech", "slug": "tech", "enabled": True, "sort_order": 90}
        fake = FakeClient(
            board_boxes=[dict(box)],
            board_items=[{"id": "old", "box_id": "box-tech", "source": "IEEE Spectrum",
                          "external_id": "https://x/1", "title": "Optical computing"}],
        )
        result = await sync_box(fake, box, tech.FETCHER)
    finally:
        tech._get = original

    check_eq("the cycle is reported as failed", result["ok"], False)
    check("last_error names the box and the reason",
          "Tech feeds" in result["error"] and "timed out" in result["error"], result["error"])
    check_eq("nothing is written", fake.upserts, [])
    check_eq("the last good headline is still there", len(fake.tables["board_items"]), 1)
    updates = [u for u in fake.updates if u["table"] == "board_boxes"]
    check("last_fetched_at is untouched", "last_fetched_at" not in updates[0]["values"])


# ── the cooldown ───────────────────────────────────────────────────────────
async def scenario_cooldown():
    print("\n── a second fetch inside six hours is skipped ───────")

    check("the interval is at least six hours",
          tech.MIN_INTERVAL_SECONDS >= 6 * 60 * 60, str(tech.MIN_INTERVAL_SECONDS))

    board._LAST_CALL.pop(tech.FETCHER.SOURCE, None)
    calls = {"n": 0}

    async def counted(_url, *, client=None):
        calls["n"] += 1
        return fixture("tech_ieee_spectrum")

    original = tech._get
    tech._get = counted
    box = {"id": "box-tech", "slug": "tech", "enabled": True, "sort_order": 90}
    now = {"t": 5000.0}
    slept = []

    async def fake_sleep(seconds):
        slept.append(seconds)
        now["t"] += seconds

    try:
        first = await sync_box(FakeClient(), box, tech.FETCHER, clock=lambda: now["t"], sleep=fake_sleep)
        now["t"] += 30 * 60
        second = await sync_box(FakeClient(), box, tech.FETCHER, clock=lambda: now["t"], sleep=fake_sleep)
        check_eq("the first call fetches", first.get("skipped"), None)
        check_eq("the next tick is skipped", second.get("skipped"), True)
        check_eq("...with no request", calls["n"], len(tech.FEEDS))
        check_eq("...and no sleep holding the job", slept, [])
        now["t"] += 6 * 60 * 60
        third = await sync_box(FakeClient(), box, tech.FETCHER, clock=lambda: now["t"], sleep=fake_sleep)
        check_eq("after six hours it fetches again",
                 (third.get("skipped"), calls["n"]), (None, 2 * len(tech.FEEDS)))
    finally:
        tech._get = original
        board._LAST_CALL.pop(tech.FETCHER.SOURCE, None)


# ── rows and registration ──────────────────────────────────────────────────
async def scenario_rows():
    print("\n── rows the database will accept ────────────────────")

    items = await tech.FETCHER.fetch(client=_StubClient(all_feeds()))
    rows = clean(items)

    check_eq("one row out", len(rows), len(items))
    check("the url survives as https", all(r["url"].startswith("https://") for r in rows))
    check("the date is UTC ISO", rows[0]["published_at"].endswith("+00:00"), rows[0]["published_at"])
    check_eq("the board's unique key dedupes a repeated story",
             len(clean(items + items)), len(rows))


def scenario_registration():
    print("\n── the box is claimed, once ─────────────────────────")

    from board import FETCHERS

    check_eq("the tech box has a fetcher", FETCHERS.get("tech"), tech.FETCHER)
    check_eq("its cooldown key is its own", tech.FETCHER.SOURCE, "Tech feeds")
    check("its source is not another fetcher's",
          [s for s, f in FETCHERS.items() if f.SOURCE == tech.SOURCE], ["tech"])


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


scenario_recorded_feeds()
scenario_guards()
scenario_title_cleanup()
asyncio.run(scenario_merges_feeds())
asyncio.run(scenario_one_dead_feed())
asyncio.run(scenario_whole_box_down())
asyncio.run(scenario_cooldown())
asyncio.run(scenario_rows())
scenario_registration()

print()
if failures:
    print(f"✗ {len(failures)} failure(s):\n")
    for f in failures:
        print(f"  - {f}")
    sys.exit(1)
print("✓ all tech fetcher tests passed")
