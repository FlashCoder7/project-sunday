"""The owner interview (PS-12): a scripted, resumable conversation that teaches
Sunday who the owner is, with NO model call.

Why no model: each question has a fixed destination, so there is nothing to
classify. A *fact* question goes to the profile. A *rule* question is a sentence
completion ("Keep your replies ___"), and the directive is a template filled
with the owner's own words. That keeps the interview off the 250/day budget,
makes its output predictable, and means a rule can only ever come from what the
owner typed into this chat (CLAUDE.md brain rule 2).

Nothing is saved on the spot. When a group's last question is answered the
facts and rules are queued as ONE approve-tier `interview_group` action, and the
interview moves on without waiting. The owner taps once per group.

State lives in `interview_state`. `step` is pure; `handle_interview` is the
database wrapper main.py calls first thing in handle_message.
"""
import asyncio
from datetime import datetime, timezone

from utils import row

SCRIPT_VERSION = 1
MAX_FACT_CHARS = 400
MAX_RULE_CHARS = 160            # the completion only; the brain budget is ~150 chars a rule
ACTIVE_WINDOW_HOURS = 2         # past this, a message is ordinary chat, not an answer

# (section, [question]) per group. kind "fact": label is prefixed to the answer.
# kind "rule": template has {a}; scope must be one of brain_ops.VALID_SCOPES.
SCRIPT = [
    {"id": "goals", "title": "Goals", "section": "Goals", "questions": [
        {"id": "goals_12m", "kind": "fact", "label": "Goals for the next 12 months",
         "ask": "What are you working toward over the next 12 months? A line or two is plenty."},
        {"id": "goals_week", "kind": "fact", "label": "A good week",
         "ask": "What does a good week look like for you?"},
    ]},
    {"id": "routines", "title": "Routines", "section": "Routine", "questions": [
        {"id": "sleep", "kind": "fact", "label": "Sleep",
         "ask": "Roughly when do you wake up and go to bed?"},
        {"id": "hours", "kind": "fact", "label": "Working hours",
         "ask": "What are your usual working hours, and which days?"},
        {"id": "quiet", "kind": "rule", "scope": "general",
         "template": "Do not notify or message me between {a}.",
         "ask": "Finish this sentence: \"Do not notify or message me between ___\" (for example: 10pm and 7am)."},
    ]},
    {"id": "work", "title": "Work and projects", "section": "Work and projects", "questions": [
        {"id": "role", "kind": "fact", "label": "Work",
         "ask": "What do you do for work?"},
        {"id": "projects", "kind": "fact", "label": "Current projects",
         "ask": "Which projects or commitments are taking most of your attention right now?"},
    ]},
    {"id": "people", "title": "People", "section": "People", "questions": [
        {"id": "close", "kind": "fact", "label": "Close people",
         "ask": "Who should I know about: family, partner, close friends? Names and how they relate to you."},
        {"id": "colleagues", "kind": "fact", "label": "People at work",
         "ask": "And at work or in your projects?"},
    ]},
    {"id": "places", "title": "Places and travel", "section": "Places and travel", "questions": [
        {"id": "home", "kind": "fact", "label": "Home area",
         "ask": "Which suburb or area do you live in?"},
        {"id": "workplace", "kind": "fact", "label": "Usual workplace",
         "ask": "Where do you usually work from?"},
        {"id": "travel", "kind": "fact", "label": "Getting around",
         "ask": "How do you usually get around, and what do you dislike on a trip?"},
        {"id": "travel_rule", "kind": "rule", "scope": "travel",
         "template": "When planning a trip, always {a}.",
         "ask": "Finish this sentence: \"When planning a trip, always ___\" (for example: leave 15 minutes of buffer)."},
    ]},
    {"id": "reporting", "title": "How I report to you", "section": None, "questions": [
        {"id": "brief_in", "kind": "rule", "scope": "general",
         "template": "In my morning briefing, always include {a}.",
         "ask": "Finish: \"In my morning briefing, always include ___\""},
        {"id": "brief_out", "kind": "rule", "scope": "general",
         "template": "In my morning briefing, never include {a}.",
         "ask": "Finish: \"In my morning briefing, never include ___\""},
        {"id": "style", "kind": "rule", "scope": "general",
         "template": "Keep your replies {a}.",
         "ask": "Finish: \"Keep your replies ___\" (for example: short, with the answer first)."},
        {"id": "warn", "kind": "rule", "scope": "general",
         "template": "Always warn me about {a}.",
         "ask": "Finish: \"Always warn me about ___\" (for example: calendar clashes)."},
    ]},
]

TOTAL_QUESTIONS = sum(len(g["questions"]) for g in SCRIPT)
TOTAL_RULES = sum(1 for g in SCRIPT for q in g["questions"] if q["kind"] == "rule")

_START = {"interview me", "start interview", "start the interview", "begin interview", "/interview"}
_RESUME = {"resume interview", "continue interview", "resume the interview", "/resume"}
_PAUSE = {"pause", "pause interview", "stop interview", "/pause"}
_CANCEL = {"cancel interview", "cancel the interview", "/cancel"}
_SKIP = {"skip", "pass", "none", "nothing", "n/a", "na", "no"}


def _norm(text: str) -> str:
    return " ".join((text or "").lower().strip().rstrip(".!").split())


def _position(state: dict) -> tuple[int, int]:
    """(1-based question number, total) for the hint on each question."""
    done = sum(len(SCRIPT[i]["questions"]) for i in range(state["group_idx"]))
    return done + state["q_idx"] + 1, TOTAL_QUESTIONS


def _ask(state: dict) -> str:
    group = SCRIPT[state["group_idx"]]
    q = group["questions"][state["q_idx"]]
    n, total = _position(state)
    return f"{group['title']} ({n}/{total})\n{q['ask']}\n\n(\"skip\" to pass, \"pause\" to stop and come back later.)"


def build_group_payload(group: dict, answers: dict) -> dict | None:
    """The one `interview_group` action for a finished group, or None if nothing was answered."""
    facts, rules = [], []
    for q in group["questions"]:
        a = (answers.get(q["id"]) or "").strip()
        if not a:
            continue
        if q["kind"] == "fact":
            facts.append({"section": group["section"], "content": f"{q['label']}: {a}"})
        else:
            rules.append({"directive": q["template"].format(a=a), "scope": q["scope"]})
    if not facts and not rules:
        return None
    return {"group": group["id"], "title": group["title"], "facts": facts, "rules": rules}


def _is_live(state: dict | None, now: datetime) -> bool:
    if not state or state.get("status") != "active":
        return False
    stamp = state.get("updated_at")
    if isinstance(stamp, str):
        stamp = datetime.fromisoformat(stamp.replace("Z", "+00:00"))
    return stamp is None or (now - stamp).total_seconds() < ACTIVE_WINDOW_HOURS * 3600


def step(state: dict | None, text: str, now: datetime | None = None):
    """One owner message in, `(handled, new_state, reply, payload)` out. Pure.

    handled False means the message is ordinary chat and nothing changes.
    """
    now = now or datetime.now(timezone.utc)
    cmd = _norm(text)
    new = dict(state) if state else None

    if cmd in _START or cmd in _RESUME:
        if new and new["status"] in ("active", "paused"):
            new["status"] = "active"
            return True, new, "Picking up where we left off.\n\n" + _ask(new), None
        if cmd in _RESUME:
            return True, state, "There is no interview in progress. Say \"interview me\" to start one.", None
        new = {"status": "active", "group_idx": 0, "q_idx": 0, "answers": {}}
        intro = (f"Let's do it: {len(SCRIPT)} short groups, {TOTAL_QUESTIONS} questions, no model "
                 "involved. Nothing is saved until you approve each group in More → Approvals.\n\n")
        return True, new, intro + _ask(new), None

    if cmd in _CANCEL and new and new["status"] in ("active", "paused"):
        new["status"] = "done"
        return True, new, "Interview cancelled. Anything already sent for approval is still waiting there.", None

    if not _is_live(new, now):
        return False, state, None, None

    if cmd in _PAUSE:
        new["status"] = "paused"
        n, total = _position(new)
        return True, new, f"Paused at question {n} of {total}. Say \"resume interview\" any time.", None

    group = SCRIPT[new["group_idx"]]
    q = group["questions"][new["q_idx"]]
    answer = (text or "").strip()
    answers = dict(new.get("answers") or {})
    if cmd not in _SKIP:
        limit = MAX_FACT_CHARS if q["kind"] == "fact" else MAX_RULE_CHARS
        if len(answer) > limit:
            return True, new, f"That is {len(answer)} characters; the limit here is {limit}. A shorter version?", None
        answers[q["id"]] = answer.rstrip(".") if q["kind"] == "rule" else answer
    new["answers"] = answers

    new["q_idx"] += 1
    payload, note = None, ""
    if new["q_idx"] >= len(group["questions"]):
        payload = build_group_payload(group, answers)
        # Drop the finished group's answers: they now live in the queued action.
        new["answers"] = {k: v for k, v in answers.items()
                          if k not in {x["id"] for x in group["questions"]}}
        note = (f"{group['title']} done: {len(payload['facts'])} fact(s) and {len(payload['rules'])} "
                "rule(s) are waiting in More → Approvals.\n\n" if payload
                else f"{group['title']}: nothing to save.\n\n")
        new["group_idx"] += 1
        new["q_idx"] = 0
        if new["group_idx"] >= len(SCRIPT):
            new["status"] = "done"
            return True, new, note + "That is everything. Review and approve the groups in More → Approvals; nothing applies until you do.", payload
    return True, new, note + _ask(new), payload


async def handle_interview(client, user_id: str, text: str, queue) -> str | None:
    """Database wrapper. `queue(payload)` queues the `interview_group` action.
    Returns the reply, or None when the message is ordinary chat."""
    res = await asyncio.to_thread(
        lambda: client.table("interview_state").select("*").eq("user_id", user_id).maybe_single().execute())
    state = row(res) or None
    handled, new, reply, payload = step(state, text)
    if not handled:
        return None
    if payload:
        await queue(payload)         # before the state moves: a failure here must not skip the group
    record = {"user_id": user_id, "status": new["status"], "group_idx": new["group_idx"],
              "q_idx": new["q_idx"], "answers": new.get("answers") or {},
              "script_version": SCRIPT_VERSION,
              "updated_at": datetime.now(timezone.utc).isoformat()}
    await asyncio.to_thread(
        lambda: client.table("interview_state").upsert(record, on_conflict="user_id").execute())
    return reply
