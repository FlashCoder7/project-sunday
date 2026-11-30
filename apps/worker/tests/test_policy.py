"""Policy boxes (PS-18): the recorded feeds, the keyword filter, a dead feed
inside a live box, a whole box down, and the six-hour cooldown.

No network: `policy._get` is replaced or handed a client whose responses are the
committed fixtures. The harness stubs `httpx.AsyncClient` to raise, so a test
that forgot the fake fails loudly.

    python3 tests/test_policy.py
"""
import asyncio
import os
import sys

sys.path.insert(0, os.path.dirname(__file__))
from _harness import setup  # noqa: E402
setup()

import board  # noqa: E402
from board import clean, sync_box  # noqa: E402
from board import policy  # noqa: E402

FIXTURES = os.path.join(os.path.dirname(__file__), "fixtures", "policy")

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
    def __init__(self, text, status_error=None):
        self.text = text
        self.content = text.encode("utf-8") if isinstance(text, str) else b""
        self._status_error = status_error

    def raise_for_status(self):
        if self._status_error:
            raise RuntimeError(self._status_error)


class _StubClient:
    """url -> text, or an exception to raise."""

    def __init__(self, responses):
        self.responses = responses
        self.asked = []

    async def get(self, url):
        self.asked.append(url)
        answer = self.responses[url]
        if isinstance(answer, Exception):
            raise answer
        return answer


def rss(*items: str) -> str:
    return (
        '<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel>'
        "<title>t</title>" + "".join(items) + "</channel></rss>"
    )


def item(title, link="https://example.com/a", date="Mon, 30 Nov 2026 05:00:00 GMT"):
    return f"<item><title>{title}</title><link>{link}</link><pubDate>{date}</pubDate></item>"


# ── the recorded feeds ─────────────────────────────────────────────────────
def scenario_recorded_feeds():
    print("\n── every recorded feed parses ───────────────────────")

    for name in sorted(os.listdir(FIXTURES)):
        if not name.endswith(".xml"):
            continue
        entries = policy._entries(fixture(name[:-4]))
        check(f"{name}: four entries", len(entries) == 4, str(len(entries)))
        check(f"{name}: titles are plain text",
              all(e["title"] and "<" not in e["title"] for e in entries))
        check(f"{name}: links are https", all(e["link"].startswith("https://") for e in entries),
              str([e["link"] for e in entries if not e["link"].startswith("https://")][:2]))
        check(f"{name}: every entry has a date", all(e["date"] for e in entries))


def scenario_namespace_quirk():
    print("\n── a feed that uses a prefix it never declared ───────")

    # Times of Oman emits `atom:link` with no xmlns:atom; strict XML rejects it.
    entries = policy._entries(fixture("policy_om_government"))
    check_eq("the Oman feed still parses", len(entries), 4)
    check_eq("and its titles are intact", entries[0]["title"],
             "Public Prosecution warns of penalties for unlicensed fundraising")

    broken = policy._entries(rss(item("Oman tax rule")))
    check_eq("an ordinary feed is unaffected", [e["title"] for e in broken], ["Oman tax rule"])

    check_eq("an html error page has no entries", policy._entries("<html><body>404</body></html>"), [])
    try:
        policy._entries("<rss><channel><item>unclosed")
    except ValueError as e:
        check("malformed xml raises rather than returning nonsense", "not a feed" in str(e))
    else:
        check("malformed xml raises rather than returning nonsense", False)


def scenario_title_cleanup():
    print("\n── titles are one plain line ─────────────────────────")

    entries = policy._entries(rss(
        item("&lt;b&gt;Tax&lt;/b&gt; &amp; visa rules\n  for expats"),
        item("Council approves   new&#160;permit fees"),
    ))
    check_eq("tags are stripped and entities decoded", entries[0]["title"],
             "Tax & visa rules for expats")
    check_eq("whitespace is collapsed", entries[1]["title"], "Council approves new permit fees")


# ── the keyword filter ─────────────────────────────────────────────────────
def scenario_keyword_filter():
    print("\n── the filter is deterministic words, not vibes ─────")

    check("a visa headline matches", policy._matches("Australia raises the visa fee"))
    check("a regulation headline matches", policy._matches("Truth in Lending (Regulation Z)"))
    check("a tariff headline matches", policy._matches("USTR team in Delhi over 25% tariff"))
    check("a general-news headline does not", not policy._matches("A scent of legacy"))
    check("'taxi' is not 'tax'", not policy._matches("Taxi drivers protest at the airport"))
    check("case does not matter", policy._matches("NEW LABOUR RULES FOR EXPATS"))


async def scenario_box_filters():
    print("\n── a box keeps the policy headlines and drops the rest ─")

    au = policy.BOXES["policy-au"]
    client = _StubClient({
        au.feeds[0]: _StubResponse(fixture("policy_au_abc")),
        au.feeds[1]: _StubResponse(fixture("policy_au_smh")),
    })
    items = await au.fetch(client=client)

    check_eq("both feeds were asked", len(client.asked), 2)
    check_eq("one Australian headline is policy", len(items), 1)
    check("and it is the visa fee", "visa" in items[0].title.lower(), items[0].title)
    check_eq("the box is the item's source", items[0].source, "ABC News")
    check_eq("the feed is recorded in the payload", items[0].payload["feed"], au.feeds[0])
    check("no unfiltered flag when something matched", "unfiltered" not in items[0].payload)


def scenario_filter_noise():
    print("\n── words that are not policy do not pass the filter ──")
    for noise in ("Arabian Business launches Luminaries 2027 awards",
                  "Bill Gates visits Mumbai", "Law enforcement officers honoured",
                  "Rule Britannia returns to the Proms"):
        check(f"not policy: {noise!r}", not policy._matches(noise))
    for real in ("ROP sets fees for security certificates in Oman",
                 "New rules for foreign investors announced",
                 "Parliament passes the new tax laws",
                 "UAE extends the golden visa to more professions"):
        check(f"policy: {real!r}", policy._matches(real))


def scenario_untrusted_xml():
    print("\n── a hostile feed cannot hurt the worker ─────────────")

    bomb = ('<?xml version="1.0"?><!DOCTYPE l [<!ENTITY a "aaaaaaaaaa">'
            '<!ENTITY b "&a;&a;&a;&a;&a;&a;&a;&a;&a;&a;">'
            '<!ENTITY c "&b;&b;&b;&b;&b;&b;&b;&b;&b;&b;">'
            '<!ENTITY d "&c;&c;&c;&c;&c;&c;&c;&c;&c;&c;">]>'
            '<rss><channel><item><title>&d;</title><link>https://x.test/1</link></item></channel></rss>')
    try:
        policy._entries(bomb)
        check("an entity bomb is refused, not expanded", False)
    except ValueError as e:
        check("an entity bomb is refused, not expanded", "entities" in str(e), str(e))
    check_eq("an ordinary feed is untouched by the guard",
             len(policy._entries(fixture("policy_au_abc"))) > 0, True)

    big = _StubResponse("<rss>" + "x" * (policy.MAX_FEED_BYTES + 1) + "</rss>")
    try:
        asyncio.run(policy._get("https://x.test/feed", client=_StubClient({"https://x.test/feed": big})))
        check("an oversize feed is refused", False)
    except ValueError as e:
        check("an oversize feed is refused", "bytes" in str(e), str(e))


async def scenario_publisher_names():
    print("\n── each headline names its own publisher ─────────────")

    check_eq("Business Standard is not 'Economic Times'",
             policy._publisher("https://www.business-standard.com/rss/economy-102.rss"), "Business Standard")
    check_eq("a subdomain still resolves", policy._publisher("https://economictimes.indiatimes.com/x.cms"), "Economic Times")
    check_eq("an unknown feed shows its host rather than a wrong name",
             policy._publisher("https://example.org/feed"), "example.org")
    check("a lookalike domain is not mistaken for a known one",
          policy._publisher("https://notabc.net.au/feed") != "ABC News")
    ind = policy.BOXES["policy-in"]
    client = _StubClient({
        ind.feeds[0]: _StubResponse(fixture("policy_in_economic_times")),
        ind.feeds[1]: _StubResponse(fixture("policy_in_business_standard")),
        ind.feeds[2]: _StubResponse(fixture("policy_in_zerodha")),
    })
    items = await ind.fetch(client=client)
    names = {i.source for i in items}
    check("a box with three feeds shows more than one publisher", len(names) > 1, str(names))
    check("and every one is a real publisher name", names <= set(policy._PUBLISHERS.values()), str(names))


async def scenario_nothing_matches():
    print("\n── a quiet day still fills the tile ─────────────────")

    ae = policy.BOXES["policy-ae"]
    client = _StubClient({ae.feeds[0]: _StubResponse(fixture("policy_ae_arabian_business"))})
    items = await ae.fetch(client=client)

    entries = policy._entries(fixture("policy_ae_arabian_business"))
    check("none of the recorded headlines match a keyword",
          not any(policy._matches(e["title"]) for e in entries))
    check_eq("the newest entries are shown anyway", len(items), len(entries))
    check("and are marked as unfiltered", all(i.payload.get("unfiltered") for i in items))


# ── feeds failing ──────────────────────────────────────────────────────────
async def scenario_one_dead_feed():
    print("\n── one dead feed does not cost the box ──────────────")

    au = policy.BOXES["policy-au"]
    client = _StubClient({
        au.feeds[0]: RuntimeError("500 Internal Server Error"),
        au.feeds[1]: _StubResponse(fixture("policy_au_smh")),
    })
    items = await au.fetch(client=client)

    check("the surviving feed was asked", len(client.asked) == 2)
    check_eq("the surviving feed fills the box", len(items), 4)
    check("with the fallback flag, since SMH had no keyword match",
          all(i.payload.get("unfiltered") for i in items))
    check("rows only claim the feed that answered",
          all(i.payload["feed"] == au.feeds[1] for i in items))


async def scenario_whole_box_down():
    print("\n── a box with no working feed keeps its last good ───")

    async def dead(_url, *, client=None):
        raise RuntimeError("timed out after 12s")

    original = policy._get
    policy._get = dead
    try:
        box = {"id": "box-ae", "slug": "policy-ae", "enabled": True, "sort_order": 70}
        client = FakeClient(
            board_boxes=[dict(box)],
            board_items=[{"id": "old", "box_id": "box-ae", "source": "Arabian Business",
                          "external_id": "https://x/1", "title": "UAE free zone law"}],
        )
        result = await sync_box(client, box, policy.BOXES["policy-ae"])
    finally:
        policy._get = original

    check_eq("the cycle is reported as failed", result["ok"], False)
    check("last_error says which box and why",
          "Arabian Business" in result["error"] and "timed out" in result["error"], result["error"])
    check_eq("nothing is written", client.upserts, [])
    check_eq("the last good headline is still there", len(client.tables["board_items"]), 1)
    updates = [u for u in client.updates if u["table"] == "board_boxes"]
    check("last_fetched_at is untouched", "last_fetched_at" not in updates[0]["values"])


# ── the cooldown ───────────────────────────────────────────────────────────
async def scenario_cooldown():
    print("\n── a second fetch inside six hours is skipped ───────")

    check("the interval is at least six hours",
          policy.MIN_INTERVAL_SECONDS >= 6 * 60 * 60, str(policy.MIN_INTERVAL_SECONDS))

    us = policy.BOXES["policy-us"]
    board._LAST_CALL.pop(us.SOURCE, None)
    calls = {"n": 0}

    async def counted(_url, *, client=None):
        calls["n"] += 1
        return fixture("policy_us_rules")

    original = policy._get
    policy._get = counted
    box = {"id": "box-us", "slug": "policy-us", "enabled": True, "sort_order": 40}
    now = {"t": 5000.0}
    slept = []

    async def fake_sleep(seconds):
        slept.append(seconds)
        now["t"] += seconds

    try:
        first = await sync_box(FakeClient(), box, us, clock=lambda: now["t"], sleep=fake_sleep)
        now["t"] += 30 * 60  # the next fifteen-minute tick, and the one after
        second = await sync_box(FakeClient(), box, us, clock=lambda: now["t"], sleep=fake_sleep)
        check_eq("the first call fetches", first.get("skipped"), None)
        check_eq("the next tick is skipped", second.get("skipped"), True)
        check_eq("...with no request", calls["n"], 1)
        check_eq("...and no sleep holding the job", slept, [])
        now["t"] += 6 * 60 * 60
        third = await sync_box(FakeClient(), box, us, clock=lambda: now["t"], sleep=fake_sleep)
        check_eq("after six hours it fetches again", (third.get("skipped"), calls["n"]), (None, 2))
    finally:
        policy._get = original
        board._LAST_CALL.pop(us.SOURCE, None)


# ── rows and registration ──────────────────────────────────────────────────
async def scenario_rows():
    print("\n── rows the database will accept ────────────────────")

    au = policy.BOXES["policy-au"]
    client = _StubClient({
        au.feeds[0]: _StubResponse(fixture("policy_au_abc")),
        au.feeds[1]: _StubResponse(fixture("policy_au_smh")),
    })
    items = await au.fetch(client=client)
    rows = clean(items)

    check_eq("one row out", len(rows), len(items))
    check("the url survives as https", all(r["url"].startswith("https://") for r in rows))
    check("the date is UTC ISO", rows[0]["published_at"].endswith("+00:00"), rows[0]["published_at"])
    check("the external id is the link", rows[0]["external_id"].startswith("https://"))

    same = clean(items + items)
    check_eq("the board's unique key dedupes a repeated story", len(same), len(rows))


def scenario_registration():
    print("\n── six boxes, six names ─────────────────────────────")

    from board import FETCHERS

    slugs = ["policy-om", "policy-us", "policy-in", "policy-au", "policy-ae", "policy-sg"]
    check_eq("every seeded policy box has a fetcher",
             [s for s in slugs if s not in FETCHERS], [])
    sources = [FETCHERS[s].SOURCE for s in slugs]
    check_eq("each box has its own cooldown key", len(set(sources)), len(slugs))
    check("every box waits six hours",
          all(FETCHERS[s].MIN_INTERVAL_SECONDS >= 6 * 60 * 60 for s in slugs))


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
scenario_namespace_quirk()
scenario_title_cleanup()
scenario_keyword_filter()
asyncio.run(scenario_box_filters())
scenario_filter_noise()
scenario_untrusted_xml()
asyncio.run(scenario_publisher_names())
asyncio.run(scenario_nothing_matches())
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
print("✓ all policy fetcher tests passed")
