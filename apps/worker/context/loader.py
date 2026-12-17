"""Synchronous caches for anything injected into the system prompt.

router.build_system_prompt() is called on the hot path and is not async, so
both the profile and the learned directives are cached in module state and
refreshed explicitly — on worker start, and after any write that changes them.
"""
from supabase import Client

_cache: str = ""
_directives: list[dict] = []


def fetch_and_cache_profile(client: Client) -> str:
    """Fetches the profile from Supabase and caches it for synchronous router usage."""
    global _cache
    res = client.table("user_profile").select("content").limit(1).execute()
    if res.data:
        _cache = res.data[0].get("content", "")
    else:
        _cache = ""
    return _cache


def get_profile() -> str:
    return _cache


async def fetch_and_cache_directives(client: Client, user_id: str) -> list[dict]:
    """Refresh the cached active directive set for a user.

    Async because every caller is already in async context and this runs after
    writes; the DB call is pushed to a thread to avoid blocking the loop.
    """
    global _directives
    import asyncio

    try:
        res = await asyncio.to_thread(
            lambda: client.table("brain_directives")
            .select("id, directive, scope, weight")
            .eq("user_id", user_id)
            .eq("active", True)
            .order("weight", desc=True)
            .order("created_at", desc=False)
            .execute()
        )
        _directives = res.data or []
    except Exception as e:
        # A brain that cannot be read must never take the worker down — the
        # assistant simply runs without learned directives this cycle.
        print(f"[brain] could not load directives: {e}")
        _directives = []
    return _directives


def get_directives() -> list[dict]:
    return _directives


# PS-81: open-task digest. Refreshed per message, but at most every 30 s, so a
# burst of messages costs one read and a task changed by the last turn shows up.
_task_digest: str = ""
_task_digest_at: float = 0.0
TASK_DIGEST_TTL = 30.0


async def refresh_task_digest(client: Client, user_id: str, tz: str) -> str:
    global _task_digest, _task_digest_at
    import asyncio, time
    from datetime import datetime
    from zoneinfo import ZoneInfo
    from task_digest import render_task_digest

    if time.monotonic() - _task_digest_at < TASK_DIGEST_TTL:
        return _task_digest
    try:
        res = await asyncio.to_thread(
            lambda: client.table("tasks")
            .select("title, status, due_date, progress_pct, next_step, last_reviewed_at, updated_at, created_at, is_archived")
            .eq("user_id", user_id)
            .in_("status", ["open", "in_progress"])
            .eq("is_archived", False)
            .limit(200)
            .execute()
        )
        _task_digest = render_task_digest(res.data or [], datetime.now(ZoneInfo(tz)).date())
        _task_digest_at = time.monotonic()
    except Exception as e:
        # Like the brain: an unreadable task list must never fail the turn.
        print(f"[tasks] could not load digest: {e}")
    return _task_digest


def get_task_digest() -> str:
    return _task_digest
