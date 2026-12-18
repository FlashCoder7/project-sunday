"""tool_select.select_tools — pure, plus a size check against the real registry."""
import sys, os, json
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from tool_select import select_tools, CORE
from tools.registry import TOOLS

names = {t["name"] for t in TOOLS}
assert CORE <= names, CORE - names
from tool_select import GROUPS
for _, g in GROUPS:
    assert g <= names, g - names

s = select_tools("What is on my calendar tomorrow?")
assert "calendar_create" in s and "trip_plan" not in s and "gmail_draft" not in s
s = select_tools("how do I get to Central station by 9")
assert "trip_plan" in s and "transit_departures" in s and "gmail_search" not in s
s = select_tools("draft a reply to Sam's email")
assert "gmail_draft" in s and "trip_plan" not in s
assert select_tools("hi") == CORE                       # chit-chat: core only
assert select_tools("what should I focus on this afternoon") is None   # unsure: send everything
s = select_tools("yes do it", ["Shall I book the dentist appointment for Friday?"])
assert "calendar_create" in s                             # follow-up keeps context
s = select_tools("remember I prefer aisle seats")
assert "brain_learn" in s and "update_profile" in s

def size(ns): return len(json.dumps([t for t in TOOLS if ns is None or t["name"] in ns]))
full, cal = size(None), size(select_tools("What is on my calendar tomorrow?"))
print(f"declarations: all {full} chars, calendar question {cal} chars ({100 - cal * 100 // full}% smaller)")
assert cal < full * 0.6
print("✓ tool select tests passed")
