"""PS-33: an approved action's confirmation goes back to the thread that asked.

Drives the real execute_action and _queue_write_tier from main.py against a
recording fake database. The registry and set_status are replaced, so no tool
runs and nothing leaves the process.

Needs the worker's dependencies (it imports main), like test_agent_loop:
    pip install -r apps/worker/requirements.txt
    python3 tests/test_approval_thread.py
"""
import asyncio
import os
import sys
from types import SimpleNamespace

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
for k in ("SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "GEMINI_API_KEY"):
    os.environ.setdefault(k, "test")

try:
    import main  # noqa: E402
except ModuleNotFoundError as e:
    print(f"SKIP: {e.name} is not installed (pip install -r apps/worker/requirements.txt).")
    sys.exit(0)

T1 = "11111111-1111-1111-1111-111111111111"
failures = []


def check(label, ok):
    if ok:
        print(f"  ok  {label}")
    else:
        failures.append(label)


class Table:
    def __init__(self, db, name):
        self.db, self.name, self._fail = db, name, False

    def insert(self, row):
        self.db.inserts.append((self.name, dict(row)))
        self._row = row
        if self.name == "action_queue" and self.db.reject_thread_column and "thread_id" in row:
            self._fail = True
        return self

    def __getattr__(self, _):          # update / eq / select / order ... all chain
        return lambda *a, **k: self

    def execute(self):
        if self._fail:
            self._fail = False
            raise RuntimeError("column action_queue.thread_id does not exist")
        return SimpleNamespace(data=[{"id": "a1"}])


class DB:
    def __init__(self, reject_thread_column=False):
        self.inserts, self.reject_thread_column = [], reject_thread_column

    def table(self, name):
        return Table(self, name)


async def _noop(*a, **k):
    return None

main.set_status = _noop
main.push_approval = _noop
main._make_registry = lambda c, u: {"fake_tool": (lambda **kw: _ok())}


async def _ok():
    return "done"


def run(action, db=None):
    db = db or DB()
    asyncio.run(main.execute_action(db, action))
    return [row for name, row in db.inserts if name == "messages"]


base = {"id": "a1", "user_id": "u1", "action_type": "fake_tool", "payload": {"x": 1}}

print("\n── execute_action ────────────────────────────────────")
msgs = run({**base, "thread_id": T1})
check("an approved action's confirmation carries its thread", msgs and msgs[0].get("thread_id") == T1)
msgs = run(dict(base))
check("an action with no thread inserts no thread_id (the trigger files it in General)",
      msgs and "thread_id" not in msgs[0])
msgs = run({**base, "action_type": "missing_tool", "thread_id": T1})
check("a failed action's message also returns to its thread",
      msgs and msgs[0].get("model_used") == "system" and msgs[0].get("thread_id") == T1)

print("\n── _queue_write_tier ─────────────────────────────────")
db = DB()
asyncio.run(main._queue_write_tier(db, "u1", "calendar_create", {"title": "x"}, T1))
(table, row), = [i for i in db.inserts if i[0] == "action_queue"]
check("the queue row records the thread as a column", row.get("thread_id") == T1)
check("the payload stays standalone (no thread inside it)", "thread_id" not in row["payload"])
db = DB()
asyncio.run(main._queue_write_tier(db, "u1", "calendar_create", {"title": "x"}))
check("no thread given: no column written", "thread_id" not in db.inserts[0][1])
db = DB(reject_thread_column=True)
asyncio.run(main._queue_write_tier(db, "u1", "calendar_create", {"title": "x"}, T1))
rows = [i[1] for i in db.inserts if i[0] == "action_queue"]
check("a database without the column still queues the approval (retry without it)",
      len(rows) == 2 and "thread_id" in rows[0] and "thread_id" not in rows[1])
class Boom(DB):
    def table(self, name):
        raise RuntimeError("network down")
try:
    asyncio.run(main._queue_write_tier(Boom(), "u1", "calendar_create", {}, T1))
    check("an unrelated error is not swallowed", False)
except RuntimeError:
    check("an unrelated error is not swallowed", True)

print("\n── the interview queues its cards in the thread it ran in ──")
src = open(os.path.join(os.path.dirname(__file__), "..", "main.py"), encoding="utf-8").read()
check("the interview's queue callback passes the thread",
      '"interview_group", payload, thread_id)' in src)
prompt = open(os.path.join(os.path.dirname(__file__), "..", "router.py"), encoding="utf-8").read()
check("the system prompt no longer says Sunday runs on a Mac", "running on Alstone's Mac" not in prompt)

if failures:
    print("\nFAILED:\n  " + "\n  ".join(failures))
    sys.exit(1)
print("\n✓ approval-thread tests passed")
