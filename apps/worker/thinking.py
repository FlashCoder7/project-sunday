"""Pick Gemini's thinking level for one model round, with no model call.

Why: Gemini 3 at its default level took 60 to 85 s before its first tool call
(measured 2026-12-17). Quick lookups should be quick; real planning may think.

Rules, in order:
1. The owner can say so in the message: `/think minimal|low|medium|high`, `/quick`
   (minimal) or `/deep` (high). `high` is only ever reached this way.
2. Rounds after the first (the model is reading tool results) use `low`.
3. Short chit-chat and plain lookups use `minimal`.
4. Planning, comparing, drafting, or a long message use `medium`.
5. Everything else uses the configured default.
"""
import re

LEVELS = ("minimal", "low", "medium", "high")
_ALIASES = {"/quick": "minimal", "/deep": "high"}
_THINK = re.compile(r"(?:^|\s)/think\s+(minimal|low|medium|high)\b", re.I)
_HARD = re.compile(
    r"\b(plan|compare|versus|vs|why|analy[sz]e|optimi[sz]e|itinerary|trip|"
    r"strategy|draft|summari[sz]e|decide|trade-?offs?|explain|reschedule|prioriti[sz]e)\b",
    re.I,
)


def choose_thinking_level(message: str, round_index: int = 0, default: str = "low") -> str:
    text = message or ""
    m = _THINK.search(text)
    if m:
        return m.group(1).lower()
    for alias, level in _ALIASES.items():
        if re.search(rf"(?:^|\s){re.escape(alias)}\b", text, re.I):
            return level
    if round_index > 0:
        return "low"
    words = len(text.split())
    if _HARD.search(text) or words > 60:
        return "medium"
    if words <= 4:
        return "minimal"
    return default if default in LEVELS else "low"
