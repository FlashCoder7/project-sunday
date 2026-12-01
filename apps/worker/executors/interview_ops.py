"""Apply one approved interview group: its facts to the profile, its rules to the brain.

Runs only after the owner approves the group's card. Rules go through
`brain_learn` with source="user", so every brain constraint still applies: the
40-rule and 6000-character caps, supersede-don't-stack, and the provenance check.
One failing rule (a full brain, say) is reported and does not stop the rest.
"""
from executors.brain_ops import brain_learn
from executors.profile_ops import update_profile

MAX_FACTS_PER_GROUP = 8
MAX_RULES_PER_GROUP = 6


async def interview_group(client, user_id: str, group: str = "", title: str = "",
                          facts: list | None = None, rules: list | None = None, **_ignored) -> str:
    facts = list(facts or [])[:MAX_FACTS_PER_GROUP]
    rules = list(rules or [])[:MAX_RULES_PER_GROUP]
    lines, failed, failed_facts = [], 0, 0

    for f in facts:
        section, content = (f.get("section") or "General"), (f.get("content") or "").strip()
        if not content:
            continue
        try:
            await update_profile(client, user_id, section, content)
            lines.append(f"profile: {content}")
        except ValueError as e:
            failed_facts += 1
            lines.append(f"not saved ({e})")

    for r in rules:
        try:
            lines.append(await brain_learn(client, user_id, directive=r.get("directive", ""),
                                           scope=r.get("scope", "general"), weight=3, source="user"))
        except ValueError as e:
            failed += 1
            lines.append(f"not saved ({e})")

    head = f"{title or group}: {len(facts) - failed_facts} fact(s) saved"
    head += f", {len(rules) - failed} of {len(rules)} rule(s) learned." if rules else "."
    return head + ("\n" + "\n".join(lines) if lines else "")
