"""PS-87: send only the tools a message can need. Pure, no model.

All 24 declarations (~20 KB) rode on every round of every turn. A core set is
always sent; topic groups are added by keyword over the new message and the
last two history entries (so "yes, book it" keeps the calendar tools). When
nothing beyond the core matches, every tool is sent: a missing tool costs
accuracy, an extra one only costs tokens. Approvals are unaffected: each call
is still a named tool with its own tier.
"""
import re

CORE = {"task_create", "task_update", "task_list", "calendar_query", "schedule_reminder", "web_search"}

GROUPS = [
    (re.compile(r"\b(calendar|meeting|event|appointment|book|reschedul\w*|postpone|cancel|invite)\b", re.I),
     {"calendar_create", "calendar_update"}),
    (re.compile(r"\b(go|get to|travel|train|bus|tram|ferry|metro|trip|route|leave|drive|walk|station|stop|"
                r"nearby|near me|directions|commute|transit|depart\w*|arriv\w*|how far|how long to)\b", re.I),
     {"travel_directions", "trip_plan", "leave_by", "nearby_services", "save_place", "transit_departures"}),
    (re.compile(r"\b(e-?mails?|mail|inbox|gmail|draft|reply|sender|unread)\b", re.I),
     {"gmail_search", "gmail_read_body", "gmail_priority_scan", "gmail_draft"}),
    (re.compile(r"https?://|\b(url|link|website|web ?page|article)\b", re.I), {"web_fetch"}),
    (re.compile(r"\b(files?|notes? file|document|folder|save (it|this) to)\b", re.I),
     {"file_read", "file_write", "file_list"}),
    (re.compile(r"\b(remember|always|never|from now on|i prefer|my (name|birthday|address|job|routine)|"
                r"i (am|live|work)|i'm)\b", re.I),
     {"update_profile", "brain_learn"}),
]


def select_tools(message: str, recent: list[str] | None = None) -> set[str] | None:
    """Tool names to send for this turn, or None for all of them."""
    text = " ".join([message or ""] + list(recent or [])[-2:])
    picked = set(CORE)
    for pattern, names in GROUPS:
        if pattern.search(text):
            picked |= names
    return None if picked == CORE and not _is_chat(message) else picked


_CHAT = re.compile(r"^\s*(hi|hello|hey|thanks|thank you|ok|okay|cool|good (morning|night))\b", re.I)


def _is_chat(message: str) -> bool:
    return bool(_CHAT.match(message or ""))
