# Ticket plan and live board


## Live status board (source of truth while ClickUp is out of quota)

Status: `todo` · `doing` · `PR #n` · `merged` · `blocked: why`. **Builder** C = Claude, F = Freebuff.
Rules: Freebuff takes the first `todo` F row in its queue whose dependencies are `merged`, sets that row to `doing` **in its PR**, then `PR #n` when it opens it. Claude sets `merged` after the owner merges. One ticket per branch `freebuff/ps-<n>-<slug>`; never push to a branch with an open PR. Freebuff prompt: [../freebuff-sunday.md](../freebuff-sunday.md).

| Ticket | What | By | Status |
|---|---|---|---|
| PS-3 to PS-12, PS-15 to PS-21, PS-23, PS-32, PS-33 | Foundations, threads, interview engine, board schema, fetchers and page | C/F | merged |
| PS-34 to PS-36, PS-47 | UI foundation, chat redesign, five-tab nav, approval cards, currency box | C | merged |
| PS-13 | Interview card UI (payload `{group,title,facts:[{section,content}],rules:[{directive,scope}]}`) | F | merged |
| PS-24 | Command palette | F | merged |
| PS-37 | Replace emoji/glyphs with `Icon`, `aria-label` on icon buttons (skip More and NavBar) | F | merged |
| PS-38 | Convert **Today** (`app/page.tsx`): see spec below | F | merged |
| PS-39 | Convert **Approvals** (`approvals/page.tsx`): see spec below | F | merged |
| PS-40 | Convert **Tasks** (`tasks/page.tsx`): see spec below | F | merged |
| PS-41 | Convert **Schedule** (lives under Today): primitives, 44px targets, loading/empty/error, pure date helpers with tests | F | merged |
| PS-42a | Convert **Travel** page: primitives, 44px targets, token-only CSS, loading/empty/warning/error states | F | merged |
| PS-42b | Convert **Travel** OptionCard and Services to the primitives | F | merged |
| PS-43 | Traces into Settings (row in Settings, gone from More), then convert it to the primitives | F | merged |
| PS-44 | Convert **Health** to the primitives; no emoji icons | F | merged |
| PS-45 | Convert **Settings** and Saved places; Profile off Tailwind zinc onto tokens | F | merged |
| PS-59 | Chat/Board polish: "New message" pill instead of forced scroll, tap a message for Copy / Make a task, pull to refresh on Board, skeletons | F | merged |
| PS-60 | Voice memo in: mic button using the browser's speech recognition, text lands in the composer (nothing auto-sent); small `chat/page.tsx` edit, new `VoiceButton.tsx` | F | merged |
| PS-65 | Chat actions made visible: approval cards read as what they are (calendar day/time/place/people, email preview, tasks, reminders); two new chat starters | F | merged |
| PS-61 | **Local model research and benchmark** (Freebuff, on the laptop, no code merged except a results note): see below | F | merged |
| PS-62 | **Local fallback speed pack** from PS-61: explicit `num_ctx` 8192, temperature 0.2, `think:false`, windowed messages, `qwen3.5:4b` default (all env-overridable) | F | merged |
| PS-63 | **GPU runbook**: Device Manager code 31 repair (repeatable), the measured context/VRAM ladder and what fits in 8 GB | F | merged |
| PS-72 | **Traces show why a run failed**: on the Traces page every `loop_break` and every step with `error` shows its error text (plain text, cut to 300 characters, tap to expand), not only a verdict chip. Web only. Tests for the cutting helper | F | merged |
| PS-73 | **Chat says when it is slow or failed**: after 20 s without a reply show "Still working, this is taking longer than usual"; if the turn ends with a `loop_break`, show one plain line under the reply ("I hit a problem on the way; details are in Traces", link). Small hook-in on `chat/page.tsx`, logic in a pure `.ts` with tests | F | merged |
| PS-74 | **Health shows the worker's build and age**: version from `mac_heartbeat`, "last seen n min ago", and a red state when older than 3 minutes. Web only | F | merged |
| PS-75 | **Review fixes after #125 to #128**: ~~#125 `aria-controls` points at a list that is not rendered when collapsed;~~ (done in #139); #127 the Timeline must hide on a failed *read* only, not on a failed write; #128 restore the per-scope coloured chips, use an explicit error state instead of `message.startsWith("Error")`, and use `min-height` for the profile textarea at 390px. One PR per page | F | merged |
| PS-76 | **Local hub scripts** (see `docs/design/local-hub.md`): `scripts/windows/backup-db.ps1` (nightly `pg_dump`, 14 days kept, no password in the file: read it from an environment variable), `scripts/windows/start-hub.ps1` (start Docker Desktop, wait for the engine, start the stack and the worker), `scripts/windows/ping-healthcheck.ps1` (one HTTPS ping, URL from `.env`), and runbook steps in `docs/windows-runbook.md`. No hostnames, tokens or paths of the owner in the repo | F | merged |
| PS-77 | Gemini thought-signature fix and `GEMINI_THINKING_LEVEL` (google-genai 1.75.0): tool-using answers failed on round 2 and the first call took 60 to 85 s | C | merged |
| PS-78 | **Thinking-level chip in chat**: a small control by the composer (Auto, Quick, Deep) that prepends `/quick` or `/deep` to the next message only; default Auto sends nothing. Web only; the worker already understands `/think <level>`, `/quick`, `/deep` (apps/worker/thinking.py) | F | merged |
| PS-79 | **Edit an approval, then approve again** (web only, UI part): on `ApprovalCard` an "Edit" button opens a form with ONLY the fields in `lib/approval-edit.ts` (`EDITABLE[action_type]`), posts `{patch}` to `POST /api/actions/[id]/revise` (built, see PS-83), shows the updated card with "Edited" and the same Approve/Deny buttons; errors from the route shown as plain text. "Deny" gets an optional note field posted as `{note}` to the existing deny route (it sends the note to the thread so Sunday proposes a correction). 44px targets, 16px inputs, tests for any pure helper. Do not change the API routes or `lib/approval-edit.ts` (Needs owner if a field is missing) | F | merged |
| PS-80 | **Tasks show progress** (web only): Tasks page rows show `progress_pct` as a thin bar, `next_step` as one line, and a "Needs attention" group at the top (overdue, or open and not touched for 7 days via `last_reviewed_at`/`updated_at`); tapping a row lets the owner set progress (0/25/50/75/100) and edit next step through the existing task update path. Pure grouping helper with tests | F | merged |
| PS-81 | **Task memory in the prompt, no model call**: a compact digest of open tasks (top 8 by due date and staleness, about 400 characters, cached 30 s) in the system prompt, and a deterministic review job (no model) that flags stale or overdue tasks | C | merged (review job = PS-84 overdue_check) |
| PS-82 | **Speed pack**: measure per-round latency from the new `[router] ... replied in N ms` lines first; then (a) a no-model fast path for high-confidence commands ("add task ...", "show my tasks"), (b) send only the tool declarations the message can need, (c) run several read-only tool calls in one round, (d) Flash-Lite for simple rounds | C | steps 1–2 merged (#163, #164); prefetch + tool subsetting = PS-86, PS-87 |
| PS-83 | Edit-before-approve backend: migration (`action_queue.revised_at/original_payload`, `tasks.progress_pct/next_step/last_reviewed_at`), `POST /api/actions/[id]/revise`, note on deny, task_update fields | C | merged (#140, migration applied) |
| PS-84 | **Push when a task goes overdue** (owner's choice): daily 08:45 job `overdue_check`, no model call; bell row lists titles, push is a doorbell (public topic); once per due date via `tasks.overdue_alerted_for` | C | merged |
| PS-14 | Planning-context audit | C | closed (folded into the speed work, PS-82/86/87) |
| PS-22 | Batched board summary | C | closed (folded into PS-51 check-ins) |
| PS-48 | "What Sunday knows about me" page: facts and rules, view/edit/delete (soft), profile size cap | C | merged |
| PS-49 | Live steps under each answer. C: Realtime migration + contract (this section, PR). F: `LiveSteps.tsx` and a small hook-in on the chat page | C then F | merged |
| PS-50 | One daily briefing, 1 model call a day from board + calendar + tasks | C | closed (replaced by PS-51 check-in schedule) |
| PS-51 | Smart check-ins: rule check first, no model call when idle | C | todo — owner 2026-12-18: 07:30 briefing, 18:00 wrap-up, 22:00 before-sleep (Sydney); before each event: prep + leave time; after: quick capture. Before each event, re-check it in Google Calendar first and say if it is cancelled, moved or as planned (a cancelled event sends no leave alert). Rule check first, no model call when nothing to say |
| PS-52 | Thumbs up/down: table `board_item_feedback` + RLS + SQL tests (migration `20261201120000`) | C | merged |
| PS-52b | Thumbs up/down UI on Board item rows and the detail sheet: 44px up and down buttons (`Icon`), tap again clears, optimistic with rollback on error; read the owner's votes with one select per box; `.ts` helper with tests for toggle logic. Web only; reads/writes `board_item_feedback` through the user session (never service role). No ranking or model use. Start only after the migration is applied (board row says `applied`) | F | merged |
| PS-53 | Scheduling preferences (plain text in profile, used when suggesting events) | C | todo |
| PS-54 | Export all my data (user-session client only, never service role) | C | merged |
| PS-55 | Private/free mode: Ollama model picker and badge, 0 of 250 requests; through `budget_gate.py` | C | merged into PS-88 |
| PS-56 | Sunday writes its own skills: approve-tier only, never from fetched content; **last** | C | deferred — see PS-91 |
| PS-57 | Currency trend lines (needs stored daily rates; decide after PS-22) | C | replaced by PS-92 (accurate live rates; lines dropped) |
| PS-66 | Add `docs/design/local-ai-conductor.md` to the repo, its six rows here, a pointer in `AGENTS.md`. Docs only | F | merged |
| PS-67 | Local tool calling: `_ask_ollama` gains an OpenAI-tools path (reuse `_nvidia_tools` / `_nvidia_messages`, `OLLAMA_HOST/v1`) behind `LOCAL_TOOLS=1`; `router.py` only | C | merged into PS-88 (stale branch claude/ps-68-local-first, 22ac007: owner to delete on GitHub; the proxy blocks branch deletes) |
| PS-68 | Local-first cascade: `LOCAL_FIRST=1` puts Ollama first in `pick_model` when `_probe_ollama()` is true; `budget_gate.py` | C | merged into PS-88 |
| PS-69 | `delegate` tool: declaration, `auto` tier, executor that returns `{"delegate": brief}`; the loop runs the next round with `allow_local=False`; `agent_loop.py` | C | merged into PS-88 |
| PS-70 | Jobs: `job_open`, `job_note`, `job_list` over `tasks` (`category='job'`) plus `/data/jobs/<id>.md`, 4 KB cap per file, oldest lines dropped. Default `OLLAMA_MODEL` to `gemma4:e4b`. Tests in `tests/` | F | cut (task progress + next step cover it) |
| PS-71 | Watchdog into the repo: `scripts/windows/gpu-watchdog.ps1` (reads `NTFY_TOPIC` from `.env`, never prints it), scheduled-task install and removal steps in `docs/windows-runbook.md` | F | merged |
| PS-86 | **Prefetch obvious lookups**: before the first model round, a rule (no model) spots calendar / tasks / next-trip / weather questions, runs that read tool and hands the model the result, so those answers take 1 round instead of 2. Read-tier tools only | C | merged |
| PS-87 | **Send only relevant tools**: pick 4–8 tool declarations per message by rule (always-on core + matches), not all ~24; approvals unchanged because each call is still a named tool | C | merged |
| PS-88 | **Model picker + reasoning switch** (absorbs PS-55, PS-67/68/69): Auto / Gemini / Local (Ollama, e.g. Nemotron Nano on the RTX 4070) with tool calling on local; per-message reasoning on/off; all through `budget_gate.py`. Owner wants accuracy first: Local is opt-in (private/free), never the silent default | C | todo |
| PS-89 | **Recall past chats**: `recall` read tool over Postgres full-text search of the owner's messages; no model call; returns short dated snippets | C | todo |
| PS-90 | **Chat-to-app validation**: anything the chat would record (task, contact, birthday, habit, event) is shown as a card to confirm or edit before it is saved | C | step 1 merged: task_create is approve-tier and editable on the card. Next: contacts, birthdays, habits as approve-tier tools |
| PS-91 | **Procedures ("skills")**: owner-approved step lists loaded only when a message matches (e.g. the owner's transit method: direct route, then stops near origin and destination, mixed bus/train options, compare waits and realtime). First one written from the owner's example; Sunday may *propose* new ones, approve-tier, never from fetched content | C | todo — after PS-89 |
| PS-92 | **Accurate live currency rates**: verify source freshness and show the rate's timestamp; trend lines dropped | C | todo |
| PS-93 | Remaining 390px QA fixes from `docs/design/qa-390.md` (web only) | F | merged |
| PS-26 to PS-31 | Team phase | C/F | todo, last |

Send questions or blockers in the PR description under "Needs owner", not in chat; Claude reads the board and open PRs on every session.

Numbering starts at PS-3. Each ticket = one PR, under ~300 lines, testable alone.
Builder: **F** = Freebuff, **C** = Claude (migrations, RLS, security, `budget_gate.py`).
Common out-of-scope for all: dependencies, `.github/`, secrets, anything outside the listed paths.
Standing tests: `apps/worker/tests/test_brain.py`, `./supabase/tests/run.sh`, `cd apps/web && npx tsc --noEmit && npx eslint src/`.

## Build-ready specs for Freebuff's next three (in this order)
Common to PS-38, 39, 40: branch `freebuff/ps-<n>-<slug>`, PR title `PS-<n>: <title>`, one page per PR, **no behaviour change**. Replace every inline `style={{...}}` and Tailwind zinc/hex colour on the page with the shared classes in `globals.css` (`.page`, `.page-header`, `.page-title`, `.card`, `.card-tight`, `.label`, `.chip-*`, `.btn`, `.btn-primary`, `.btn-danger`, `.tap`, `.sheet`, `.scrim`, `.error-bar`, `.empty`, `.skeleton`) and tokens (`var(--color-*)`, `var(--space-*)`, `var(--text-*)`). A page-specific class goes in a new `<page>.css` next to it, using tokens only. Loading state = `.skeleton`, errors = `.error-bar` (`role="alert"`), no data = `.empty`. Every tappable target is at least 44px, every input 16px, every icon-only button has an `aria-label`. Done when: `npx tsc --noEmit`, `npx eslint src/`, `node --test` pass; fewer than 5 inline styles remain (only truly dynamic values such as a computed width); a 390px screenshot of the page in loaded, empty and error states is in the PR. Out of scope: other pages, `NavBar`, `More`, `globals.css` changes (ask under "Needs owner"), any data or Supabase logic.
- **PS-38 Today** (`apps/web/src/app/page.tsx`, ~47 inline styles). Keep sections and order. Schedule stays under Today as before.
- **PS-39 Approvals** (`apps/web/src/app/approvals/page.tsx`, ~36 inline styles). The status pills use `.chip-*` (no white text on a fill). Keep using `ApprovalCard` and `lib/approvals.ts`; do not fork them.
- **PS-40 Tasks** (`apps/web/src/app/tasks/page.tsx`, ~19 inline styles). Check and send controls are 44px; soft-delete behaviour untouched.
After these three: PS-59 (chat and board polish), then PS-60 (voice memo). This repo is public: no personal details about the owner in PRs, issues or screenshots; use fixture data.

## PS-49 live steps: data contract
**Transport.** `agent_turns` is in the Realtime publication (migration `20261201100000`). RLS limits rows to their owner.
**Key.** Subscribe to INSERT on `agent_turns` with filter `message_id=eq.<id of the user message just sent>`. That id comes from the chat client's own insert; do not add `run_id` to the client. On mount (and after a reconnect) also select the existing rows for that `message_id`, ordered by `step_index, created_at`, so nothing missed is lost. Ignore events whose `message_id` does not match.
**What to show**, by `type`:
- `thought`: one line, `result` cut to 90 characters.
- `tool_call`: a label from `tool_name` (map known names to plain words, e.g. `plan_route` as "Planning your route"; unknown names: underscores to spaces). **Never show `args`.**
- `tool_result` (same `step_index` as its call): marks that step done; `error` set means a small "failed, trying another way". **Never show `result`.**
- `loop_break`: "Stopped early" (one line, no `error` text).
- `final`: not a step. It means the answer is being written.
**Group** a call and its result into one line keyed by `step_index`. Show at most the last 5 lines, newest at the bottom, with a spinner on the line without a result yet.
**Lifecycle.** Show while the user's message has no assistant reply. When the reply lands, remove the steps and show a small tappable chip "N steps" that opens Traces. Degraded or capped turns (`loop_break`, or a `final` after the cap) show the same lines and then the reply; the reply's own text says what happened. No data (no rows within 2s) shows the existing typing indicator only.
**Privacy.** Steps are text the model or tools produced, so render as plain text (React text nodes, no HTML). Public repo: fixtures only.
**Tests.** A pure `steps.ts` (`foldTurns(rows) -> Line[]`, label map, truncation) with `node --test` cases: ordering, call/result grouping, last-5 window, error line, loop_break, `args`/`result` never present in the output.

## A. Foundations
**PS-3 Traces survive message deletion** (C). `supabase/migrations/`: `agent_turns.message_id` CASCADE -> SET NULL; check `cold_storage_archive` does not hard-delete traces.
Done: deleting a message leaves its `agent_turns`; Traces shows "(message deleted)". Test: new case in `supabase/tests`. Out: threads. Deps: none. Apply to production after merge, verify live.

**PS-4 ROADMAP refresh** (C, with owner). `ROADMAP.md`, `README.md` status. Windows head, PS-1/2/3, Vercel reconnect, new order, owner answers, what is done/dropped/deferred.
Done: owner signs off; no stale "Mac worker" text. Tests: none. Out: code. Deps: PS-3.

**PS-5 Delete merged branches; port d2c12ec if needed** (F, C decides). Done: listed branches gone; `claude/project-sunday-context-3crdqv` ported or deleted with a note. Deps: none.

## B. Threads
**PS-6 Threads schema + General backfill + `open_thread` RPC** (C). Migration per `threads.md`, RLS `user_id = auth.uid()`, partial index, FTS index.
Done: 3-active cap holds under concurrent calls; all old messages in "General"; pinned never LRU. Tests: SQL suite (cap, LRU, pinned, soft delete, RLS). Out: UI, summaries. Deps: PS-3.

**PS-7 Worker: thread-scoped history** (F). `apps/worker/main.py`, `router.py`, `agent_loop.py` pass `thread_id`; history = that thread's last 20; `final` row writes `thread_id`; `agent_turns.thread_id` nullable.
Done: two threads never see each other's messages; loop still writes one `messages` row per turn. Tests: extend `test_agent_loop.py`. Out: summaries, drift. Deps: PS-6.

**PS-8 Thread list UI + new/rename/delete/archive/pin** (F). `apps/web/src/app/chat/`, bottom sheet at 390 px, "Archive X?" confirm, cap error for all-pinned. Done: matches `ui.md`; soft-delete only. Tests: tsc, eslint, manual 390 px screenshot. Out: search, drift. Deps: PS-6, PS-7.

**PS-9 Archived-thread search + reopen** (F). Search box over FTS (RPC from PS-6); reopen archives LRU via the same confirm. Done: finds a phrase in an archived thread, reopens it. Deps: PS-8.

**PS-10 Rolling thread summary** (C). `summariser.py` also rewrites `threads.summary` (cap 1200 chars) in its existing call; no new call. Done: summary advances `summary_through`; zero extra requests (test counts gate calls). Tests: `test_brain.py` + new. Deps: PS-7.

**PS-11 Topic-drift suggestion** (F). Pure function plus "Start a new thread?" prompt; no model call. Done: unit tests on 6 fixtures; owner can dismiss. Deps: PS-8, PS-10.

## C. Assistant
**PS-12 Interview engine** (C). Static script, fact/rule classifier, one approval card per group, resumable. Done: end-to-end with fake model produces `update_profile` and `brain_learn(source='user')` proposals, never exceeding caps. Out: UI polish. Deps: PS-7.
**PS-13 Interview UI card** (F). Progress, pause, review learned items on Profile. Deps: PS-12.
**PS-14 Briefing/planning context audit + gap fill** (C). Per `assistant.md` section 2. Done: briefing uses profile + rules (test). Deps: PS-12.

## D. Board (one data domain per ticket)
**PS-15 Board schema + cache + Realtime** (C). Tables per `board.md`, RLS, test that no board code imports brain executors. Deps: PS-6 (pattern only).
**PS-16 Fetcher framework + scheduler job** (F). `apps/worker/board/__init__.py`, job registration following `_in_flight`/`add_done_callback` rules, fixture-based tests, no model. Deps: PS-15.
**PS-17 FX fetcher** (F): Frankfurter primary, open.er-api fallback. **PS-18 Policy fetchers x6** (F; may split by country). **PS-19 Markets: BEL/TATASTEEL** (F): Yahoo `.NS` primary, Alpha Vantage `.BSE` fallback, "price unavailable" if both fail. **PS-20 Tech feeds**. **PS-21 Space/science feeds**. Each: fixtures, dedupe test, rate-limit respected. Deps: PS-16.
**PS-22 Batched summary job** (C). One call, no tools, delimited untrusted block, `items_hash` skip, stock ideas must cite a source. Done: injection fixture ("ignore previous...") yields no tool call or directive (test); <= 5 requests/day modelled. Deps: PS-16, one fetcher.
**PS-23 Board page + tiles** (F). 2-col grid, fixed order, freshness label, tap to expand, disclaimer on Watchlist. Deps: PS-15.

## E. UI polish
**PS-24 Command palette** (F). **PS-25 Tool/approval cards inline + trace side panel** (F). Deps: PS-8.

## F. Team (last)
**PS-26 Members, projects, project_members + `is_project_member`** (C). **PS-27 Scoped prompt + executor scoping + secret-leak test** (C, gate for the phase). **PS-28 Per-user budget share in `budget_gate`** (C). **PS-29 Per-member ntfy topic** (C). **PS-30 Invites + Projects shell** (F). **PS-31 Member approvals routed to owner** (C+F).
Prereq to inviting anyone: rotate the service-role key (ROADMAP deferred item) and confirm free-tier terms for multiple users.

## PS-61 Local model research (Freebuff, laptop)
Why: `router._ask_ollama` calls `client.chat(model, messages)` with **no `num_ctx`**, so Ollama's small default window silently cuts the start of the prompt, which is where the system prompt, profile and learned rules sit. It also uses `llama3.2` by default though `qwen3.5:9b` is installed, passes no temperature, no tools, and keeps 20 raw messages.
Do, in this order, and write results to `docs/design/local-model.md` (max 2 pages, a table): 
1. On the laptop run `ollama show <model>` and `ollama ps` for `llama3.2`, `qwen3.5:4b`, `qwen3.5:9b`: context length, quantisation, VRAM used at 4k, 8k, 16k `num_ctx` (8 GB card: find the largest context that stays 100% on GPU).
2. A fixed set of 12 prompts (owner profile questions, a rule-following case, a plan-my-day case, one prompt-injection text, a 2-step reasoning case), each run on each model with the real `build_system_prompt()` output, at the best `num_ctx`. Record tokens/s, whether the answer used the profile and obeyed the rules, and a 1-5 owner-style score.
3. Check: does `think`/reasoning mode on qwen3.5 help or only slow? Does a lower temperature (0.2 to 0.4) improve rule-following?
4. Context options, measured not guessed: (a) system prompt only plus last 6 messages and the thread summary, (b) full 20 messages, (c) profile trimmed to the sections that match the question. Which wins at the same context size?
5. Memory: can the local model rank the learned rules and profile sections for relevance with embeddings (`nomic-embed-text` via Ollama) so only the top N ride the request? Measure the quality against the full prompt on the same 12 prompts. No code merged for this.
Out of scope: changing worker code, `budget_gate.py`, anything in `supabase/`. Deliver the note and the raw numbers; Claude implements the winners in PS-55.
