"""overdue.pick_overdue — pure, no dependencies."""
import sys, os
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from datetime import date
from overdue import pick_overdue, bell_body

T = date(2026, 12, 17)
def task(i, due, status="open", alerted=None, archived=False):
    return {"id": i, "title": f"t{i}", "due_date": due, "status": status,
            "overdue_alerted_for": alerted, "is_archived": archived}

got = [t["id"] for t in pick_overdue([
    task(1, "2026-12-16"),                          # overdue → yes
    task(2, "2026-12-17"),                          # due today → no
    task(3, None),                                  # no due date → no
    task(4, "2026-12-10", status="done"),           # done → no
    task(5, "2026-12-10", archived=True),           # soft-deleted → no
    task(6, "2026-12-15", alerted="2026-12-15"),    # already rung → no
    task(7, "2026-12-14", alerted="2026-12-01"),    # due date moved since → yes
    task(8, "2026-12-01", status="in_progress"),    # in progress → yes
], T)]
assert got == [8, 7, 1], got
body = bell_body([task(i, "2026-12-01") for i in range(7)])
assert body.count("•") == 5 and "2 more" in body, body
print("✓ overdue tests passed")
