"""PS-12: the owner interview. No dependencies; nothing here can reach a model.

    python3 tests/test_interview.py
"""
import asyncio
import os
import sys
from datetime import datetime, timedelta, timezone

sys.path.insert(0, os.path.dirname(__file__))
from _harness import setup  # noqa: E402
setup()

import interview as iv  # noqa: E402
from interview import SCRIPT, step, build_group_payload, handle_interview  # noqa: E402
from executors.brain_ops import VALID_SCOPES  # noqa: E402
import executors.interview_ops as ops  # noqa: E402
from config import BRAIN_MAX_DIRECTIVES, BRAIN_MAX_CHARS, TOOL_TIER_MAP  # noqa: E402

failures = []


def check(label, ok):
    if ok:
        print(f"  ok  {label}")
    else:
        failures.append(label)


NOW = datetime(2026, 11, 30, 12, 0, tzinfo=timezone.utc)


def say(state, text, now=NOW):
    return step(state, text, now)


print("\n── the script itself ─────────────────────────────────")
ids = [q["id"] for g in SCRIPT for q in g["questions"]]
check("question ids are unique", len(ids) == len(set(ids)))
check("at most 15 rules, within the brain's 40-rule cap", iv.TOTAL_RULES <= 15 < BRAIN_MAX_DIRECTIVES)
check("every rule scope is valid", all(q["scope"] in VALID_SCOPES
      for g in SCRIPT for q in g["questions"] if q["kind"] == "rule"))
check("every rule template takes exactly the owner's words", all(q["template"].count("{a}") == 1
      for g in SCRIPT for q in g["questions"] if q["kind"] == "rule"))
worst = max(len(q["template"].format(a="x" * iv.MAX_RULE_CHARS)) for g in SCRIPT
            for q in g["questions"] if q["kind"] == "rule")
check("a longest-possible rule stays under brain_learn's 500-character limit", worst <= 500)
check("all rules together fit the brain's character budget even when maxed out",
      iv.TOTAL_RULES * worst <= BRAIN_MAX_CHARS)
check("every fact group names a profile section",
      all(g["section"] for g in SCRIPT if any(q["kind"] == "fact" for q in g["questions"])))
check("the interview module never touches a model",
      not any(m in open(iv.__file__).read() for m in ("genai", "route_turn", "pick_model", "check_and_increment")))
check("the action type is approve-tier", TOOL_TIER_MAP.get("interview_group") == "approve")

print("\n── a run from the start ──────────────────────────────")
handled, st, reply, payload = say(None, "interview me")
check("starting is handled and asks the first question", handled and "Goals" in reply and "12 months" in reply)
check("the first message says nothing is saved until approval", "approve" in reply.lower())
check("nothing is queued yet", payload is None)
handled, st, reply, payload = say(st, "Ship Sunday and move to Perth.")
check("the second question follows", "good week" in reply and payload is None)
handled, st, reply, payload = say(st, "Calm mornings, one deep-work block.")
check("finishing a group queues ONE payload", payload is not None and payload["group"] == "goals")
check("facts carry their label and the owner's exact words",
      payload["facts"][0] == {"section": "Goals", "content": "Goals for the next 12 months: Ship Sunday and move to Perth."})
check("a facts-only group has no rules", payload["rules"] == [])
check("the reply names what is waiting and moves straight on", "waiting" in reply and "Routines" in reply)
check("answers of a finished group are dropped from state", st["answers"] == {})

print("\n── rules are sentence completions ────────────────────")
handled, st, _, _ = say(st, "Up at 6, bed by 10.")
handled, st, _, _ = say(st, "Mon to Fri, 9 to 5.")
handled, st, reply, payload = say(st, "10pm and 7am.")
check("the rule is the template filled with the owner's words",
      payload["rules"] == [{"directive": "Do not notify or message me between 10pm and 7am.", "scope": "general"}])
check("a trailing full stop is not doubled", ".." not in payload["rules"][0]["directive"])

print("\n── skipping, length, pausing ─────────────────────────")
handled, st, _, _ = say(st, "Product designer.")        # work: role
handled, st, reply, payload = say(st, "skip")           # work: projects
check("skip on the last question still finishes the group with what was answered",
      payload and len(payload["facts"]) == 1)
handled, st, _, _ = say(st, "skip")
handled, st, reply, payload = say(st, "none")           # people group, all skipped
check("a group with every question skipped queues nothing", payload is None and "nothing to save" in reply)
long = "x" * 500
before = dict(st)
handled, st2, reply, _ = say(st, long)
check("an over-long answer is refused and the question stays put",
      handled and "limit" in reply and st2["q_idx"] == before["q_idx"] and st2["group_idx"] == before["group_idx"])
handled, st, reply, _ = say(st, "pause")
check("pause stops and says how to come back", st["status"] == "paused" and "resume interview" in reply)
handled, _, _, _ = say(st, "what's the weather?")
check("while paused, messages are ordinary chat", handled is False)
handled, st, reply, _ = say(st, "resume interview")
check("resume picks up at the same question", st["status"] == "active" and "Picking up" in reply)

print("\n── it never hijacks normal chat ──────────────────────")
check("with no interview, ordinary messages are not handled", say(None, "what's on my calendar?")[0] is False)
live = {"status": "active", "group_idx": 0, "q_idx": 0, "answers": {}, "updated_at": NOW}
check("an interview untouched for over two hours stops claiming messages",
      say(live, "remind me to call mum", NOW + timedelta(hours=3))[0] is False)
check("within the window a message is an answer", say(live, "Something", NOW + timedelta(minutes=5))[0] is True)
check("resume with nothing in progress explains instead of starting",
      "no interview in progress" in say(None, "resume interview")[2])
done = {"status": "done", "group_idx": len(SCRIPT), "q_idx": 0, "answers": {}, "updated_at": NOW}
check("a finished interview does not claim messages", say(done, "hello")[0] is False)
check("cancel ends it", say(live, "cancel interview")[1]["status"] == "done")
iso = dict(live, updated_at="2026-11-30T11:30:00+00:00")
check("a stored ISO timestamp is understood", say(iso, "Something")[0] is True)

print("\n── a complete run ────────────────────────────────────")
state, payloads = None, []
_, state, _, _ = say(None, "start interview")
for _ in range(iv.TOTAL_QUESTIONS):
    _, state, reply, p = say(state, "an answer")
    if p:
        payloads.append(p)
check("it finishes", state["status"] == "done" and "everything" in reply)
check("one card per group", len(payloads) == len(SCRIPT))
check("exactly the scripted number of rules comes out",
      sum(len(p["rules"]) for p in payloads) == iv.TOTAL_RULES)

print("\n── the database wrapper ──────────────────────────────")
class R:
    def __init__(self, data): self.data = data


class Q:
    def __init__(self, db): self.db = db
    def select(self, *_): return self
    def eq(self, *_): return self
    def maybe_single(self): return self
    def upsert(self, rec, on_conflict=None): self.db.saved.append(rec); return self
    def execute(self): return R(self.db.state)


class DB:
    def __init__(self, state=None): self.state, self.saved = state, []
    def table(self, name):
        assert name == "interview_state"
        return Q(self)


queued = []
async def queue(p): queued.append(p)

db = DB()
reply = asyncio.run(handle_interview(db, "u1", "what time is it", queue))
check("ordinary chat returns None and writes nothing", reply is None and db.saved == [])
reply = asyncio.run(handle_interview(db, "u1", "interview me", queue))
check("starting saves state and replies", reply and db.saved[-1]["status"] == "active" and db.saved[-1]["group_idx"] == 0)
db.state = dict(db.saved[-1])
asyncio.run(handle_interview(db, "u1", "g1", queue))
db.state = dict(db.saved[-1])
asyncio.run(handle_interview(db, "u1", "g2", queue))
check("a finished group is queued once", len(queued) == 1 and queued[0]["group"] == "goals")
check("the state advanced to the next group", db.saved[-1]["group_idx"] == 1)

async def failing_queue(p): raise RuntimeError("queue down")
db2 = DB({"status": "active", "group_idx": 0, "q_idx": 1, "answers": {"goals_12m": "a"},
          "updated_at": datetime.now(timezone.utc).isoformat()})
try:
    asyncio.run(handle_interview(db2, "u1", "b", failing_queue))
    raised = False
except RuntimeError:
    raised = True
check("if queueing fails the state is not advanced, so the group is not lost", raised and db2.saved == [])

print("\n── the executor ──────────────────────────────────────")
learned, profile = [], []
async def fake_learn(client, user_id, directive="", scope="general", weight=3, source="user", **kw):
    learned.append({"directive": directive, "scope": scope, "source": source})
    if "full" in directive:
        raise ValueError("The brain is full (40 active directives).")
    return f"Learned: {directive}"
async def fake_profile(client, user_id, section, content): profile.append((section, content))
ops.brain_learn, ops.update_profile = fake_learn, fake_profile

msg = asyncio.run(ops.interview_group(None, "u1", group="places", title="Places",
    facts=[{"section": "Places and travel", "content": "Home area: Artarmon"}],
    rules=[{"directive": "Keep it short.", "scope": "general", "source": "web_fetch"},
           {"directive": "This one is full.", "scope": "general"},
           {"directive": "Always warn me about clashes.", "scope": "general"}]))
check("facts go to the profile", profile == [("Places and travel", "Home area: Artarmon")])
check("every rule is learned with source='user', whatever the payload says",
      learned and all(l["source"] == "user" for l in learned))
check("one rule failing does not stop the next", len(learned) == 3 and "2 of 3" in msg)
check("the failure is reported to the owner", "not saved" in msg and "full" in msg)
learned.clear(); profile.clear()
asyncio.run(ops.interview_group(None, "u1", group="g",
    facts=[{"section": "S", "content": f"f{i}"} for i in range(20)],
    rules=[{"directive": f"Rule number {i}.", "scope": "general"} for i in range(20)]))
check("a payload cannot exceed the per-group caps",
      len(profile) == ops.MAX_FACTS_PER_GROUP and len(learned) == ops.MAX_RULES_PER_GROUP)

if failures:
    print("\nFAILED:\n  " + "\n  ".join(failures))
    sys.exit(1)
print("\n✓ interview tests passed")
