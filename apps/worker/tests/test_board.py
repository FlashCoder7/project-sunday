"""Board fetcher framework (PS-16): dedupe, last-known-good, failure isolation,
timeout, cooldown, and the in-flight guard on the real scheduled job.

No network and no database: the client below answers the four query shapes the
framework uses and records what was written, and the fetchers are local fakes.

    python3 tests/test_board.py
"""
import asyncio
import os
import sys

sys.path.insert(0, os.path.dirname(__file__))
from _harness import setup  # noqa: E402
setup()

from board import (  # noqa: E402
    FETCHERS,
    JOB_NAME,
    Item,
    clean,
    register,
    run_board_job,
    sync_box,
)
from scheduler import Scheduler  # noqa: E402

failures = []


def check(label, cond, detail=""):
    if cond:
        print(f"  ok  {label}")
    else:
        failures.append(f"{label} {detail}".strip())


def check_eq(label, actual, expected):
    check(label, actual == expected, f"\n     expected: {expected!r}\n     actual:   {actual!r}")


# ── fake client ────────────────────────────────────────────────────────────
class _Resp:
    def __init__(self, data):
        self.data = data


class FakeTable:
    """Records writes and answers the reads the framework makes."""

    def __init__(self, db, name):
        self.db = db
        self.name = name
        self.filters = {}
        self._wrote = False
        self._single = False

    def select(self, *_cols):
        return self

    def eq(self, key, value):
        self.filters[key] = value
        return self

    def order(self, *_a, **_k):
        return self

    def limit(self, *_a):
        return self

    def maybe_single(self):
        self._single = True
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
        if self._single:
            return _Resp(rows[0] if rows else None)
        return _Resp(rows)


class FakeClient:
    def __init__(self, **tables):
        self.tables = {name: list(rows) for name, rows in tables.items()}
        self.tables.setdefault("upserts", [])
        self.tables.setdefault("updates", [])

    def table(self, name):
        return FakeTable(self.tables, name)

    @property
    def upserts(self):
        return self.tables["upserts"]

    @property
    def updates(self):
        return self.tables["updates"]


class FakeFetcher:
    def __init__(self, items=None, error=None, delay=0.0, source="test-source", interval=0):
        self.SOURCE = source
        self.MIN_INTERVAL_SECONDS = interval
        self._items = items or []
        self._error = error
        self._delay = delay
        self.calls = 0

    async def fetch(self):
        self.calls += 1
        if self._delay:
            await asyncio.sleep(self._delay)
        if self._error:
            raise self._error
        return self._items


BOX = {"id": "box-1", "slug": "fx", "enabled": True, "sort_order": 10}


# ── dedupe ─────────────────────────────────────────────────────────────────
async def scenario_dedupe():
    print("\n── dedupe ────────────────────────────────────────────")

    rows = clean(
        [
            Item(source="s", external_id="1", title="first"),
            Item(source="s", external_id="1", title="second"),
            Item(source="s", external_id="2", title="different id"),
        ]
    )
    check_eq("a repeated (source, id) collapses to one row", len(rows), 2)
    check_eq("the later item wins", rows[0]["title"], "second")

    client = FakeClient()
    await sync_box(client, BOX, FakeFetcher([
        Item(source="s", external_id="1", title="a"),
        Item(source="s", external_id="1", title="b"),
    ]))
    check_eq("one upsert call", len(client.upserts), 1)
    written = client.upserts[0]
    check_eq("one row reaches the database", len(written["rows"]), 1)
    check_eq("deduped on the unique key", written["on_conflict"], "box_id,source,external_id")
    check_eq("the row carries its box", written["rows"][0]["box_id"], "box-1")


async def scenario_row_shape():
    print("\n── row shape the database will accept ────────────────")

    rows = clean([
        Item(source="s", external_id="1", title="x", url="javascript:alert(1)"),
        Item(source="s", external_id="2", title="y" * 500),
        Item(source="s", external_id="3", title="   "),
        "not an item",
    ])
    by_id = {r["external_id"]: r for r in rows}

    check_eq("a non-https url loses the link", by_id["1"]["url"], None)
    check("an overlong title is trimmed to the column limit", len(by_id["2"]["title"]) == 300,
          f"got {len(by_id['2']['title'])}")
    check("a blank title is dropped", "3" not in by_id)
    check("a non-Item is dropped", len(rows) == 2)


# ── last known good ────────────────────────────────────────────────────────
async def scenario_failure_keeps_items():
    print("\n── a failing fetch keeps the last good items ─────────")

    client = FakeClient()
    result = await sync_box(client, BOX, FakeFetcher(error=RuntimeError("503 from source")))

    check_eq("the result says it failed", result["ok"], False)
    check_eq("nothing was written to board_items", len(client.upserts), 0)

    box_updates = [u for u in client.updates if u["table"] == "board_boxes"]
    check_eq("the box was updated once", len(box_updates), 1)
    values = box_updates[0]["values"]
    check("last_error says why", "503" in values["last_error"], values.get("last_error"))
    check("last_fetched_at is untouched", "last_fetched_at" not in values, str(values))


async def scenario_timeout():
    print("\n── a slow fetch is a failure, not a slow success ─────")

    client = FakeClient()
    result = await sync_box(client, BOX, FakeFetcher(delay=0.3), timeout=0.05)

    check_eq("reported as failed", result["ok"], False)
    check("the error names the timeout", "timed out" in result["error"], result["error"])
    check_eq("no rows written", len(client.upserts), 0)


async def scenario_one_failure_does_not_stop_the_job():
    print("\n── one box failing does not stop the next ────────────")

    FETCHERS.clear()
    broken = FakeFetcher(error=RuntimeError("boom"))
    working = FakeFetcher([Item(source="s", external_id="9", title="headline")])
    register("box-a", broken)
    register("box-b", working)

    client = FakeClient(
        user_profile=[{"user_id": "u1", "name": "Al", "content": ""}],
        board_boxes=[
            {"id": "b1", "slug": "box-a", "user_id": "u1", "enabled": True, "sort_order": 10},
            {"id": "b2", "slug": "box-b", "user_id": "u1", "enabled": True, "sort_order": 20},
            {"id": "b3", "slug": "no-fetcher-yet", "user_id": "u1", "enabled": True, "sort_order": 30},
        ],
    )

    await run_board_job(client, None)

    check_eq("the broken fetcher ran", broken.calls, 1)
    check_eq("the good one ran anyway", working.calls, 1)
    check_eq("only the good box's items were written", len(client.upserts), 1)
    check_eq("and they belong to the second box", client.upserts[0]["rows"][0]["box_id"], "b2")


# ── cooldown ───────────────────────────────────────────────────────────────
async def scenario_cooldown():
    print("\n── per-source cooldown ───────────────────────────────")

    slept = []
    now = {"t": 1000.0}

    async def fake_sleep(seconds):
        slept.append(seconds)
        now["t"] += seconds

    # A short interval is waited out (arXiv asks for 3 s between calls).
    quick = FakeFetcher([Item(source="s", external_id="1", title="t")], source="quick-src", interval=3)
    await sync_box(FakeClient(), BOX, quick, clock=lambda: now["t"], sleep=fake_sleep)
    check_eq("no wait on the first call", slept, [])
    await sync_box(FakeClient(), BOX, quick, clock=lambda: now["t"], sleep=fake_sleep)
    check_eq("a short interval is waited out", [round(s) for s in slept], [3])
    check_eq("...and the second fetch really ran", quick.calls, 2)

    # A long interval (a 15-minute price poll) must not hold the job: it is skipped.
    slept.clear()
    slow = FakeFetcher([Item(source="s", external_id="1", title="t")], source="poll-src", interval=900)
    first = await sync_box(FakeClient(), BOX, slow, clock=lambda: now["t"], sleep=fake_sleep)
    now["t"] += 60
    client = FakeClient()
    second = await sync_box(client, BOX, slow, clock=lambda: now["t"], sleep=fake_sleep)
    check_eq("a long cooldown is skipped, not slept", slept, [])
    check_eq("...without fetching", slow.calls, 1)
    check_eq("...reported as skipped and not a failure", (first.get("skipped"), second.get("skipped"), second["ok"]), (None, True, True))
    check_eq("...and nothing is written, so last_fetched_at stays honest", (client.upserts, client.updates), ([], []))
    now["t"] += 900
    third = await sync_box(FakeClient(), BOX, slow, clock=lambda: now["t"], sleep=fake_sleep)
    check_eq("once the interval has passed it fetches again", (slow.calls, third.get("skipped")), (2, None))


# ── dates ──────────────────────────────────────────────────────────────────
def scenario_dates():
    print("\n── a bad date loses the date, not the batch ──────────")
    from board import clean

    def date_of(value):
        return clean([Item(source="s", external_id="1", title="t", published_at=value)])[0]["published_at"]

    check_eq("ISO with Z is normalised to UTC", date_of("2026-11-30T05:00:00Z"), "2026-11-30T05:00:00+00:00")
    check_eq("an RSS (RFC 822) date is understood", date_of("Mon, 30 Nov 2026 05:00:00 GMT"), "2026-11-30T05:00:00+00:00")
    check_eq("an offset is converted to UTC", date_of("2026-11-30T15:00:00+10:00"), "2026-11-30T05:00:00+00:00")
    check_eq("a naive time is taken as UTC", date_of("2026-11-30T05:00:00"), "2026-11-30T05:00:00+00:00")
    check_eq("nonsense becomes None", date_of("N/A"), None)
    check_eq("an empty string becomes None", date_of(""), None)
    check_eq("None stays None", date_of(None), None)
    rows = clean([Item(source="s", external_id="1", title="good", published_at="2026-11-30T05:00:00Z"),
                  Item(source="s", external_id="2", title="bad date", published_at="soon-ish")])
    check_eq("the item with a bad date is still kept", [r["title"] for r in rows], ["good", "bad date"])


# ── the scheduler's guard, on the real job ─────────────────────────────────
async def scenario_not_started_twice():
    print("\n── a slow job is not started twice ───────────────────")

    FETCHERS.clear()
    slow = FakeFetcher([Item(source="s", external_id="1", title="t")], delay=0.08)
    register("box-a", slow)

    client = FakeClient(
        user_profile=[{"user_id": "u1", "name": "Al", "content": ""}],
        board_boxes=[
            {"id": "b1", "slug": "box-a", "user_id": "u1", "enabled": True, "sort_order": 10}
        ],
        scheduled_jobs=[
            {
                "id": "j1",
                "job_name": JOB_NAME,
                "cron_expr": "0 * * * *",
                "timezone": "Australia/Sydney",
                "enabled": True,
            }
        ],
    )

    sched = Scheduler(client, "")
    sched.register_handler(JOB_NAME, run_board_job)

    first = asyncio.create_task(sched.run_now(JOB_NAME))
    await asyncio.sleep(0.03)  # long enough to be inside the fetch
    second = await sched.run_now(JOB_NAME)

    check_eq("a second run is refused while the first is in flight", second, False)
    check_eq("the fetcher ran exactly once", slow.calls, 1)

    await first
    check("the guard is released afterwards", JOB_NAME not in sched._in_flight)
    check_eq("so the job can run again", await sched.run_now(JOB_NAME), True)


asyncio.run(scenario_dedupe())
asyncio.run(scenario_row_shape())
asyncio.run(scenario_failure_keeps_items())
asyncio.run(scenario_timeout())
asyncio.run(scenario_one_failure_does_not_stop_the_job())
asyncio.run(scenario_cooldown())
scenario_dates()
asyncio.run(scenario_not_started_twice())

print()
if failures:
    print(f"✗ {len(failures)} failure(s):\n")
    for f in failures:
        print(f"  - {f}")
    sys.exit(1)
print("✓ all board framework tests passed")
