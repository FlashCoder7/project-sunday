import os
from pathlib import Path
from dotenv import load_dotenv

load_dotenv()

# ── Model IDs ──────────────────────────────────────────────────────────────
# Every ID is overridable from the environment, so the next retirement is an
# .env change rather than a code change. Defaults are the IDs verified live on
# 2026-11-17 (GET /v1beta/models, then one generateContent each) — see
# ROADMAP.md. The 2.0 IDs (shut down 1 Jun 2026) and the 2.5 Pro tier (left the
# free tier 1 Apr 2026) are gone from the cascade entirely rather than left in
# place to fail on every turn.
GEMINI_MODEL = os.getenv("GEMINI_MODEL", "gemini-3.5-flash")
GEMINI_LITE_MODEL = os.getenv("GEMINI_LITE_MODEL", "gemini-3.5-flash-lite")
# Thinking tokens are drawn from this same allowance on the Gemini models, and
# they are spent BEFORE any visible output. At 2048, a question needing a
# couple of reasoning steps against ~20 tool declarations could burn the lot
# and return a candidate with no parts at all — which the loop then reported
# as "I couldn't complete that request with the current budget" on a day with
# 4 requests used out of 100. The free tier is gated on requests per day, not
# tokens, so a higher ceiling costs nothing against the 250/day cap.
GEMINI_MAX_TOKENS = 8192
GEMINI_TEMPERATURE = 0.3
# One model round may wait this long before the next tier is tried (measured
# 2026-12-17: a Flash round took 79 s on a calendar question).
GEMINI_CALL_TIMEOUT = float(os.getenv("GEMINI_CALL_TIMEOUT", "30"))
# Gemini 3 thinks for a long time by default (60 to 85 s before the first tool call
# was measured on 2026-12-17). "low" keeps chat snappy; set GEMINI_THINKING_LEVEL=""
# to leave the model default.
GEMINI_THINKING_LEVEL = os.getenv("GEMINI_THINKING_LEVEL", "low")

# PS-61 scored qwen3.5:4b 10/12 on the fixed prompts, level with the 9B at 1.7x
# the speed; llama3.2 scored 8/12 and repeated its whole system prompt under the
# injection prompt, which both qwen models refused. Set this to qwen3.5:9b for
# more quality once Ollama can use the GPU.
OLLAMA_MODEL = os.getenv("OLLAMA_MODEL", "qwen3.5:4b")
# S2 points this at the Windows laptop; localhost is the Mac.
OLLAMA_HOST = os.getenv("OLLAMA_HOST", "http://localhost:11434")
# Spelled out because Ollama's default window is 4096 tokens and the system
# prompt alone is about 450: twenty messages pushed the profile and the learned
# rules out of the window, and Ollama keeps the tail, not the start (PS-61).
OLLAMA_NUM_CTX = int(os.getenv("OLLAMA_NUM_CTX", "8192"))
# 0.2 followed the rules better than 0.9 in the twelve fixed prompts, at the
# same speed.
OLLAMA_TEMPERATURE = float(os.getenv("OLLAMA_TEMPERATURE", "0.2"))

# Per-user daily LLM budget limits (tunable)
DAILY_FLASH_LIMIT = 100
GLOBAL_FLASH_CEILING = 200

DAILY_LITE_LIMIT = 300
GLOBAL_LITE_CEILING = 500

# ── Agentic loop ───────────────────────────────────────────────────────────
# Maximum think→act→observe rounds in a single user turn. Each round is a
# model call against the same 250/day budget as conversation, so this is a
# spend ceiling as much as a runaway guard. Five covers the chains that
# actually come up (calendar → travel, gmail search → read → draft).
MAX_TOOL_ITERS = 5

# ── Learning brain ─────────────────────────────────────────────────────────
# Learned directives ride in the system prompt on EVERY request, so these caps
# are a budget control as much as a quality one: 40 rules at ~120 chars is
# roughly 1.5k tokens on all 250 daily requests. Raise deliberately.
BRAIN_MAX_DIRECTIVES = 40
BRAIN_MAX_CHARS = 6000
# The whole profile also rides every request (no summarising), so it is capped too.
# Mirrored in apps/web/src/app/profile/actions.ts; the worker is the enforcer for
# model-proposed writes, the web action for the owner's own edits.
PROFILE_MAX_CHARS = 8000
# The summariser proposes at most this many inferred directives per run, so a
# single chatty conversation cannot flood the approvals queue.
BRAIN_MAX_PROPOSALS_PER_RUN = 2

# The rolling summary of one chat thread rides every request in that thread, like
# the brain, so it is capped the same way: a hard character limit, not a goal.
THREAD_SUMMARY_MAX_CHARS = 1200
# How much unfolded history one summariser run may fold in (it is one model call).
THREAD_FOLD_MAX_MESSAGES = 40
THREAD_FOLD_MAX_CHARS_PER_MESSAGE = 500

# Minutes of slack built into a leave-by time. Your choice; some people want
# 15. It is the difference between a calm walk to the stop and a run.
TRAVEL_BUFFER_MINUTES = 5

# ── The local network ──────────────────────────────────────────────────────
# How far to walk to reach a boarding point, by what you would be boarding.
# Different numbers because people behave differently: a 20-minute walk to a
# metro is normal and a 20-minute walk to a bus stop is not, when a closer stop
# runs the same service.
WALK_RADIUS_BUS_M = 800
WALK_RADIUS_RAIL_M = 2000

# Boarding points evaluated per trip, chosen for VARIETY rather than proximity
# — one stop per distinct route. Five nearest stops would otherwise be five
# stops on the same road served by the same bus, which is the failure this
# whole mechanism exists to fix. Each is one concurrent TfNSW query.
BOARDING_POINT_LIMIT = 5

# The car is for once in a while, so park-and-ride has to clear a bar rather
# than appear routinely: it must beat the best transit option by this much
# before it is worth mentioning at all.
PARK_RIDE_MIN_SAVING_MIN = 10
# How far it is worth driving to reach a station.
PARK_RIDE_RADIUS_M = 5000

HEARTBEAT_INTERVAL_SECONDS = 30
WORKER_RECONNECT_MAX_RETRIES = 5
WORKER_RECONNECT_BACKOFF_BASE_SECONDS = 2
APPROVAL_POLL_INTERVAL_SECONDS = 5
# How often the worker looks for a trip the app asked it to plan. Tighter
# than the approval poll because somebody is watching a spinner: this is the
# floor on how long Plan takes to answer, and it costs one cheap SELECT.
TRAVEL_POLL_INTERVAL_SECONDS = 2
APPROVAL_HOLD_SECONDS = 5

# Overridable because the path is not the same everywhere the worker can run —
# a container has no ~/Projects/PersonalAI. The default is unchanged, so the Mac
# behaves exactly as before unless something deliberately sets the variable.
#
# Resolved ONCE, here. `file_ops.file_write` resolves the path it is about to
# write and then asks whether it sits under the root; if the root itself is a
# symlink, that comparison is between a resolved path and an unresolved one and
# never matches. On the Mac `~/Projects/PersonalAI` became a symlink to
# ~/Developer/project-sunday on 17 Nov, which turned every file_write into
# "Error: path outside allowed root" — the check was working, on two different
# spellings of the same directory. Resolving here also makes an env var that
# points at a symlink behave like a plain directory. The container's `/data` is
# absolute and not a link, so it resolves to itself.
#
# This is a safety boundary (file_write cannot escape it), so it is worth being
# explicit that it is now only as trustworthy as the environment. That is an
# acceptable trade here: the same environment already holds the service-role
# key, so anything that can set this can do far worse directly.
ALLOWED_WRITE_ROOT = Path(os.getenv(
    "ALLOWED_WRITE_ROOT",
    str(Path.home() / "Projects" / "PersonalAI"))).expanduser().resolve()

SUPABASE_URL = os.environ["SUPABASE_URL"]
SUPABASE_SERVICE_ROLE_KEY = os.environ["SUPABASE_SERVICE_ROLE_KEY"]
GEMINI_API_KEY = os.environ["GEMINI_API_KEY"]

# OpenRouteService replaced Google Maps: the Directions API refuses every
# request without a billing account attached, which this project will not
# have. ORS is key-only with no card, 2000 directions/day, and returns 403
# at the cap rather than a bill.
OPENROUTESERVICE_API_KEY = os.environ.get("OPENROUTESERVICE_API_KEY", "")
TFNSW_API_KEY = os.environ.get("TFNSW_API_KEY", "")
GROQ_API_KEY = os.environ.get("GROQ_API_KEY", "")
GROQ_MODEL = os.getenv("GROQ_MODEL", "llama-3.3-70b-versatile")

# NVIDIA's OpenAI-compatible endpoint. Sits between the Gemini tiers and
# Groq: it does tool calling, so a turn that still needs a tool keeps it.
# No key means the tier is skipped — it is not an error, just a provider
# this machine has not been given.
NVIDIA_BASE_URL = os.getenv("NVIDIA_BASE_URL", "https://integrate.api.nvidia.com/v1")
NVIDIA_API_KEY = os.getenv("NVIDIA_API_KEY", "")
NVIDIA_MODEL = os.getenv("NVIDIA_MODEL", "meta/llama-3.3-70b-instruct")
# Forum reports for the free endpoint run to ~40 requests/minute. This is a
# per-process window guard on top of the daily ledger, so a failover storm
# cannot earn a 429 either.
NVIDIA_RPM_LIMIT = int(os.getenv("NVIDIA_RPM_LIMIT", "40"))
# The free endpoint is credit-limited rather than requests/day, so these are
# a local spend guard, not a mirror of a published cap.
DAILY_NVIDIA_LIMIT = int(os.getenv("DAILY_NVIDIA_LIMIT", "200"))
GLOBAL_NVIDIA_CEILING = int(os.getenv("GLOBAL_NVIDIA_CEILING", "400"))
TOOL_TIER_MAP = {
    # File operations
    "file_read":            "auto",
    "file_list":            "auto",
    "file_write":           "approve",
    "file_delete":          "hold",
    # Calendar
    "calendar_query":       "auto",
    "calendar_create":      "approve",
    "calendar_update":      "approve",
    "calendar_delete":      "hold",
    # Gmail
    "gmail_search":         "auto",
    "gmail_read_body":      "auto",
    "gmail_priority_scan":  "auto",
    "gmail_draft":          "approve",
    "gmail_send":           "hold",
    # Tasks
    "task_create":          "approve",   # owner 2026-12-18: everything the chat records is confirmed first (PS-90)
    "task_update":          "auto",
    "task_list":            "auto",
    # Web
    "web_fetch":            "auto",
    "web_search":           "auto",
    # Travel
    "travel_directions":    "auto",
    "transit_departures":   "auto",
    "trip_plan":            "auto",
    "leave_by":             "auto",
    "nearby_services":      "auto",
    # Approve, not auto: saved_places is read by every later trip, so a wrong
    # "work" quietly redirects every future answer rather than failing once.
    "save_place":           "approve",
    # Profile & memory
    "update_profile":       "approve",
    "brain_learn":          "approve",
    # The owner interview's one card per group. Not a model tool: it is queued by
    # interview.py and never declared to the model, so it costs no prompt tokens.
    "interview_group":      "approve",
    # Reminders
    "schedule_reminder":    "approve",
    # Dangerous
    "shell_cmd":            "hold",
}

# ── External integrations ──────────────────────────────────────────────────
TAVILY_API_KEY   = os.getenv("TAVILY_API_KEY", "")
NTFY_TOPIC       = os.getenv("NTFY_TOPIC", "")
NTFY_URL         = f"https://ntfy.sh/{NTFY_TOPIC}" if NTFY_TOPIC else ""
# Open-Meteo — no key required
USER_LAT         = float(os.getenv("USER_LAT", "-33.8688"))   # Sydney
USER_LNG         = float(os.getenv("USER_LNG", "151.2093"))
USER_TIMEZONE    = os.getenv("USER_TIMEZONE", "Australia/Sydney")
