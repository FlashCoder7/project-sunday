"""task_create must not send a flexibility_score outside the table's 1..5 CHECK.
    python3 tests/test_task_create.py"""
import asyncio, os, sys
sys.path.insert(0, os.path.dirname(__file__))
from _harness import setup
setup()
from executors.task_ops import task_create


class Q:
    def __init__(self, sink): self.sink = sink
    def insert(self, row): self.sink.append(row); return self
    def execute(self):
        from types import SimpleNamespace
        return SimpleNamespace(data=[{"id": "abcdefgh12345678"}])

class C:
    def __init__(self): self.rows = []
    def table(self, _): return Q(self.rows)

c = C()
msg = asyncio.run(task_create(c, "u", title="Renew passport", due_date="2026-12-18"))
row = c.rows[0]
ok = row.get("flexibility_score", 3) in range(1, 6) and "Task created" in msg

# task_update: progress is clamped, 100 marks done, next_step is cut to 200
from executors.task_ops import task_update
class U:
    def __init__(self): self.upd = None
    def table(self, _): return self
    def update(self, u): self.upd = u; return self
    def eq(self, *a): return self
    def execute(self):
        from types import SimpleNamespace
        return SimpleNamespace(data=[{"id": "abcdefgh12345678", "title": "t"}])
u = U()
asyncio.run(task_update(u, "u", task_id="abc", progress_pct=250, next_step="x" * 500))
ok2 = u.upd["progress_pct"] == 100 and u.upd["status"] == "done" and len(u.upd["next_step"]) == 200 and "last_reviewed_at" in u.upd
ok = ok and ok2
print("ok" if ok else f"FAIL {row} {msg} {u.upd}")
sys.exit(0 if ok else 1)
