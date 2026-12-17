# Local AI conductor and watchdog (PS-66 to PS-71)

Status 2026-12-08. This is the design and ticket list for making the laptop's
local model the first stop for chat: it keeps track of jobs, hands hard work to
the bigger free models through the budget gate, and answers in context. Read
`CLAUDE.md` first; every rule there still holds. Where this note and
`CLAUDE.md` disagree, `CLAUDE.md` wins and the row is `blocked: needs owner`.

## Where things stand (measured on the laptop, 8 Dec)

- Ollama is on CUDA now (the code-31 fix in `docs/windows-runbook.md` held).
- Server env (user variables, not repo): `OLLAMA_FLASH_ATTENTION=1`,
  `OLLAMA_KV_CACHE_TYPE=q8_0`, `OLLAMA_CONTEXT_LENGTH=8192`,
  `OLLAMA_KEEP_ALIVE=-1`, `OLLAMA_NUM_PARALLEL=1`, `OLLAMA_MAX_LOADED_MODELS=1`.
- 18-case eval (`think:false`, `num_ctx` 8192, temperature 0.2), 3 runs each:

| Model | Score | Speed (tok/s, GPU) | Notes |
|---|---|---|---|
| `gemma4:e4b` | 51/54 | about 126 | passed the prompt-injection case every run; weak at "book X" (treats it as a question) |
| `qwen3.5:9b` | 50/54 | about 43 | best reasoning, slow |
| `qwen3.5:4b` | 15/18 (1 run) | about 74 | leaked a codename in the injection case |

- The worker uses `gemma4:e4b` through an **untracked** `docker-compose.override.yml`
  (`OLLAMA_MODEL: gemma4:e4b`). Do not commit it; PS-70 changes the default properly.
- Gemma 4 E4B returned valid JSON tool calls in the eval, so the old reason for
  "Ollama is last because it does not call tools" no longer holds on this machine.
- A GPU watchdog script exists on the laptop (`D:\ai\watchdog\gpu-watchdog.ps1`):
  alerts through the existing ntfy topic when the NVIDIA device fails, Ollama is
  down, a model falls back to CPU (`size_vram == 0`), the worker is unhealthy, or
  C: is under 5 GB. One alert per problem per 6 hours.

## The design in one paragraph

The local model answers first. It can call the same tools as the cloud models
(Ollama speaks the OpenAI tools format, which `_nvidia_turn` already builds). When
a job is too hard, it does not call a cloud model itself: it calls a `delegate`
tool whose observation tells the loop to run the **next round** on the cloud
tier with a short brief. That keeps `route_turn` the only path to a model and
every round on the 250/day ledger. Jobs are `tasks` rows with `category='job'`
plus one capped notes file per job, so context survives restarts and the local
model can re-read a job instead of holding it in its 8k window.

## Tickets

| Ticket | What | By | Status |
|---|---|---|---|
| PS-66 | Add this note to `docs/design/`, the rows below to the board, a pointer in `AGENTS.md`. Docs only | F | todo |
| PS-67 | Local tool calling: `_ask_ollama` gains an OpenAI-tools path (reuse `_nvidia_tools` / `_nvidia_messages`, base URL `OLLAMA_HOST/v1`), behind `LOCAL_TOOLS=1`. Touches `router.py` only | F | todo |
| PS-68 | Local-first cascade: `LOCAL_FIRST=1` puts Ollama first in `pick_model` when `_probe_ollama()` is true. Touches `budget_gate.py` | C | blocked: needs owner |
| PS-69 | `delegate` tool: declaration, `auto` tier, executor that returns `{"delegate": brief}`; the loop runs the next round with `allow_local=False`. Touches `agent_loop.py` | C | blocked: needs owner |
| PS-70 | Jobs: `job_open`, `job_note`, `job_list` over `tasks` (`category='job'`) plus `/data/jobs/<id>.md`, 4 KB cap per file, oldest lines dropped. Default `OLLAMA_MODEL` to `gemma4:e4b`. Tests in `tests/` | F | todo, after PS-67 |
| PS-71 | Watchdog into the repo: `scripts/windows/gpu-watchdog.ps1` (reads `NTFY_TOPIC` from `.env`, never prints it), scheduled-task install and removal steps in `docs/windows-runbook.md` | F | todo |

Later, not ticketed: a LiteLLM gateway in front of the free cloud APIs once the
owner has the keys (keys live only in the laptop's `.env`).

## Rules for these tickets

- PS-68 and PS-69 touch files outside Freebuff's lane (`budget_gate.py`,
  `agent_loop.py`). Freebuff does not start them; if PS-70 needs them, stop and
  write "Needs owner".
- Every model round still goes through `pick_model` and `check_and_increment`.
  Local rounds count on the Ollama tier, which has no daily cap, but are logged.
- `delegate` briefs are built from the conversation, never from fetched web text
  pasted verbatim; strip it to a summary.
- Job notes are facts about work, not rules. They never become
  `brain_directives`.
- This repo is public. No personal details, hostnames, ntfy topics or student
  data in PRs, notes or screenshots.
- Test with `python3 apps/worker/tests/test_brain.py` and the new tests. For
  PS-67, also run one tool-calling chat against the local model and paste the
  trace (not the content) in the PR.
