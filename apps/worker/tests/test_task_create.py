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
print("ok" if ok else f"FAIL {row} {msg}")
sys.exit(0 if ok else 1)
