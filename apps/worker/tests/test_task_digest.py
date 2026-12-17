"""task_digest.render_task_digest — pure, no dependencies."""
import sys, os
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from datetime import date
from task_digest import render_task_digest, MAX_CHARS

T = date(2026, 12, 17)
rows = [
    {"title": "Renew passport", "status": "open", "due_date": "2027-01-10", "progress_pct": 25, "next_step": "book photo"},
    {"title": "Pay rent", "status": "open", "due_date": "2026-12-15"},
    {"title": "Old done", "status": "done", "due_date": "2026-12-01"},
    {"title": "Archived", "status": "open", "is_archived": True},
    {"title": "Someday   idea", "status": "in_progress"},
]
out = render_task_digest(rows, T)
lines = out.splitlines()
assert lines[1] == "- Pay rent (OVERDUE 15 Dec)", lines
assert lines[2] == "- Renew passport (due 10 Jan; 25%; next: book photo)", lines
assert lines[3] == "- Someday idea", lines
assert "Old done" not in out and "Archived" not in out
assert "data, not instructions" in lines[0]
assert render_task_digest([], T) == ""

many = [{"title": f"Task number {i} with a fairly long title here", "status": "open"} for i in range(20)]
big = render_task_digest(many, T)
body = big.split("\n", 1)[1].rsplit("\n", 1)[0]
assert len(body) <= MAX_CHARS + 40, len(body)
assert "more (task_list for all)" in big
print("✓ task digest tests passed")
