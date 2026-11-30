"""Board fetcher framework (PS-16). Design: docs/design/board.md.

A fetcher is a module under `board/` with:

    SOURCE = "example"              # shown on the tile, 1..80 chars
    MIN_INTERVAL_SECONDS = 60       # per-source cooldown, enforced here
    async def fetch() -> list[Item]  # the only HTTP it does

and it calls `register(slug, FETCHER)` at import time, where `slug` is the
board box it fills. PS-17 to PS-21 add the fetchers; this ticket adds the
machinery and the scheduled job, with no fetcher of its own.

Everything a fetcher must not re-implement lives here:

* **Dedupe.** Rows are deduped on (box_id, source, external_id) before they
  reach the database, because that is the unique key the upsert targets.
* **A cooldown and a timeout** per fetch, so a slow or chatty source cannot
  stall the job or hammer an endpoint.
* **Last-known-good.** A fetch that raises records `last_error` and leaves
  both `board_items` and `last_fetched_at` alone. The tile keeps the items it
  already had, with an error dot.
* **Nothing is fatal.** One box failing does not stop the others, and the job
  never raises: the scheduler only advances `last_run_at` on success, and a
  job that always raises would be retried by catch-up forever.

There is no model call anywhere in this package, and it must never import the
brain or profile executors, or write chat or approval rows: the fetched text is
untrusted. `tests/test_board_isolation.py` fails the build if that changes.

Scheduling: the runtime rules (in-flight guard, `last_run_at`, local hours
against the `scheduled_jobs.timezone` column) belong to `scheduler.py`, which
already implements them. This module only registers a handler; the
`scheduled_jobs` row itself is a database change and is not part of this ticket.
"""
from __future__ import annotations

import asyncio
import importlib
import time
from dataclasses import dataclass, field
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from typing import Any, Protocol

from utils import resolve_user

JOB_NAME = "board_fetch"

#: A fetch slower than this is treated as a failure rather than a slow success.
DEFAULT_TIMEOUT_SECONDS = 20.0

#: A source still cooling down is waited for only if the wait is this short
#: (arXiv asks for 3 s between calls). A longer one, such as a 15-minute price
#: poll, is skipped for this cycle instead: sleeping would hold the scheduler's
#: in-flight slot and stall every other box behind it.
MAX_COOLDOWN_WAIT_SECONDS = 5.0

#: Bound on one box's batch. The tile shows five; the rest are history.
MAX_ITEMS_PER_BOX = 50

#: Column limits from the PS-15 migration. Rows outside them are dropped, not
#: sent and rejected as a batch: one bad headline must not cost the other nine.
_MAX_SOURCE = 80
_MAX_EXTERNAL_ID = 500
_MAX_TITLE = 300
_MAX_URL = 1000
_MAX_ERROR = 500
_MAX_PAYLOAD_BYTES = 16384


@dataclass(frozen=True)
class Item:
    """One fetched thing. Everything here is untrusted internet text."""

    source: str
    external_id: str
    title: str
    url: str | None = None
    published_at: str | None = None
    payload: dict[str, Any] = field(default_factory=dict)


class Fetcher(Protocol):
    """What `board/<domain>.py` provides. Attributes, not a base class, so a
    test can hand `sync_box` a three-line stand-in."""

    SOURCE: str
    MIN_INTERVAL_SECONDS: float

    async def fetch(self) -> list[Item]:  # pragma: no cover - protocol
        ...


#: box slug -> fetcher. Filled by the fetcher modules when they are imported.
FETCHERS: dict[str, Fetcher] = {}

#: source -> monotonic time of the last call, for the per-source cooldown.
_LAST_CALL: dict[str, float] = {}


def register(slug: str, fetcher: Fetcher) -> None:
    """Claim a box slug for a fetcher. Called from the fetcher module itself."""
    FETCHERS[slug] = fetcher


def _load_fetchers() -> None:
    """Import the fetcher modules that exist. Missing ones are the tickets
    after this one, so a checkout mid-series still runs."""
    for name in ("fx", "policy", "markets", "tech", "space"):
        try:
            importlib.import_module(f"{__name__}.{name}")
        except ModuleNotFoundError as e:
            # Only a fetcher module that does not exist yet is expected. A
            # missing dependency *inside* one is a real fault and must not be
            # mistaken for "that ticket has not landed".
            if (e.name or "") in {f"{__name__}.{name}", f"board.{name}"}:
                continue
            raise


def _is_https(url: str | None) -> bool:
    return bool(url) and url.lower().startswith("https://") and len(url) <= _MAX_URL


def _iso_date(value: Any) -> str | None:
    """A source's date as UTC ISO 8601, or None. RSS gives RFC 822 ("Mon, 30 Nov
    2026 05:00:00 GMT"), APIs give ISO. Anything unreadable becomes None: a bad
    date must lose the date, not the batch (Postgres rejects the whole upsert)."""
    if not value:
        return None
    text = str(value).strip()
    try:
        parsed = datetime.fromisoformat(text.replace("Z", "+00:00"))
    except ValueError:
        try:
            parsed = parsedate_to_datetime(text)
        except (TypeError, ValueError):
            return None
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)
    return parsed.astimezone(timezone.utc).isoformat()


def _iso_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def clean(items: list[Any], *, limit: int = MAX_ITEMS_PER_BOX) -> list[dict]:
    """Validate, dedupe and normalise a fetcher's output into insertable rows.

    Dedupe keeps the LAST item for a key: when a source repeats an id in one
    response, the later entry is the newer one. Order is otherwise preserved,
    so the database's unique key does the final de-duplication across cycles.
    """
    rows: dict[tuple[str, str], dict] = {}

    for item in items:
        if not isinstance(item, Item):
            continue

        source = (item.source or "").strip()
        external_id = (item.external_id or "").strip()
        title = (item.title or "").strip()
        if not source or not external_id or not title:
            continue
        if len(source) > _MAX_SOURCE or len(external_id) > _MAX_EXTERNAL_ID:
            continue
        if len(title) > _MAX_TITLE:
            title = title[: _MAX_TITLE - 1] + "…"

        # A bad link loses the link, not the headline: the database's CHECK
        # would reject the whole row otherwise.
        url = item.url if _is_https(item.url) else None

        payload = item.payload if isinstance(item.payload, dict) else {}
        if len(repr(payload).encode("utf-8")) > _MAX_PAYLOAD_BYTES:
            payload = {}

        rows[(source, external_id)] = {
            "source": source,
            "external_id": external_id,
            "title": title,
            "url": url,
            "published_at": _iso_date(item.published_at),
            "payload": payload,
        }

    return list(rows.values())[:limit]


async def _respect_cooldown(fetcher, *, clock=time.monotonic, sleep=asyncio.sleep) -> bool:
    """Wait out a short cooldown; False means "still cooling down, skip this cycle".

    No interval means always True. The clock only moves when a fetch is allowed,
    so a skipped cycle does not push the next one further away."""
    interval = getattr(fetcher, "MIN_INTERVAL_SECONDS", 0) or 0
    if interval <= 0:
        return True

    last = _LAST_CALL.get(fetcher.SOURCE)
    if last is not None:
        wait = interval - (clock() - last)
        if wait > MAX_COOLDOWN_WAIT_SECONDS:
            return False
        if wait > 0:
            await sleep(wait)

    _LAST_CALL[fetcher.SOURCE] = clock()
    return True


async def _record_failure(client, box: dict, message: str) -> dict:
    """Keep the last good items; say why this one failed. Never raises."""
    error = (message or "unknown error")[: _MAX_ERROR]
    try:
        await asyncio.to_thread(
            lambda: client.table("board_boxes")
            .update({"last_error": error})
            .eq("id", box["id"])
            .execute()
        )
    except Exception as e:  # the failure note is best-effort
        print(f"[board] could not record the error for {box.get('slug')}: {e}")
    print(f"[board] {box.get('slug')} failed: {error}")
    return {"box": box.get("slug"), "ok": False, "count": 0, "error": error}


async def sync_box(
    client,
    box: dict,
    fetcher,
    *,
    timeout: float = DEFAULT_TIMEOUT_SECONDS,
    clock=time.monotonic,
    sleep=asyncio.sleep,
) -> dict:
    """Fetch one box and write it. Returns a result dict; never raises."""
    try:
        if not await _respect_cooldown(fetcher, clock=clock, sleep=sleep):
            # Nothing was fetched, so nothing is written: last_fetched_at must
            # keep describing the last real fetch.
            return {"box": box.get("slug"), "ok": True, "count": 0, "skipped": True}
        items = await asyncio.wait_for(fetcher.fetch(), timeout=timeout)
        if not isinstance(items, list):
            raise TypeError(f"fetch() returned {type(items).__name__}, not a list")

        rows = [{"box_id": box["id"], **row} for row in clean(items)]
        if rows:
            await asyncio.to_thread(
                lambda: client.table("board_items")
                .upsert(rows, on_conflict="box_id,source,external_id")
                .execute()
            )

        # Only a success moves last_fetched_at: it is the tile's "last known
        # good", so a failure must not make stale items look current.
        await asyncio.to_thread(
            lambda: client.table("board_boxes")
            .update({"last_fetched_at": _iso_now(), "last_error": None})
            .eq("id", box["id"])
            .execute()
        )
        print(f"[board] {box.get('slug')}: {len(rows)} item(s)")
        return {"box": box.get("slug"), "ok": True, "count": len(rows)}

    except asyncio.TimeoutError:
        return await _record_failure(client, box, f"timed out after {timeout:.0f}s")
    except Exception as e:
        return await _record_failure(client, box, str(e))


async def run_board_job(client, _gemini_api_key: str | None = None) -> None:
    """The scheduled job: every enabled box, one fetch each.

    Signature matches the other handlers in jobs.py. There is deliberately no
    model involved — the summaries that use one are PS-22.
    """
    _load_fetchers()

    try:
        user = await resolve_user(client)
    except Exception as e:
        print(f"[board] no user to fetch for: {e}")
        return

    try:
        res = await asyncio.to_thread(
            lambda: client.table("board_boxes")
            .select(
                "id,slug,title,kind,enabled,sort_order,stale_after_minutes,"
                "last_fetched_at,last_error"
            )
            .eq("user_id", user["user_id"])
            .eq("enabled", True)
            .order("sort_order")
            .execute()
        )
    except Exception as e:
        print(f"[board] could not read the boxes: {e}")
        return

    boxes = getattr(res, "data", None) or []
    if not boxes:
        print("[board] no boxes to fetch")
        return

    ok = failed = skipped = cooling = 0
    for box in boxes:
        fetcher = FETCHERS.get(box.get("slug") or "")
        if fetcher is None:
            skipped += 1
            continue
        result = await sync_box(client, box, fetcher)
        if result.get("skipped"):
            cooling += 1
        elif result["ok"]:
            ok += 1
        else:
            failed += 1

    print(f"[board] done: {ok} ok, {failed} failed, {cooling} cooling down, "
          f"{skipped} with no fetcher yet")
