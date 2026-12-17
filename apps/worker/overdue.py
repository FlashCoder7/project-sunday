"""Which tasks to tell the owner about as newly overdue. Pure, no model call.

A task is overdue when it is still open (or in progress), not archived, and its
due date is before today in the owner's timezone. `overdue_alerted_for` holds
the due date we last alerted on, so each task rings once per due date: moving
the due date makes it eligible again, re-running the job does not.
"""
from datetime import date

OPEN = ("open", "in_progress")


def pick_overdue(tasks: list[dict], today: date) -> list[dict]:
    out = []
    for t in tasks:
        due = t.get("due_date")
        if not due or t.get("status") not in OPEN or t.get("is_archived"):
            continue
        if date.fromisoformat(str(due)[:10]) >= today:
            continue
        if t.get("overdue_alerted_for") and str(t["overdue_alerted_for"])[:10] == str(due)[:10]:
            continue
        out.append(t)
    return sorted(out, key=lambda t: str(t["due_date"]))


def bell_body(tasks: list[dict], limit: int = 5) -> str:
    lines = [f"• {t['title']} (due {str(t['due_date'])[:10]})" for t in tasks[:limit]]
    if len(tasks) > limit:
        lines.append(f"…and {len(tasks) - limit} more on the Tasks page.")
    return "\n".join(lines)
