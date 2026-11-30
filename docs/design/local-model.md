# Local model research (PS-61)

Measured on the Windows laptop on 2026-11-30, Ollama 0.40.19, 15.6 GiB RAM,
NVIDIA GeForce RTX 4070 Laptop GPU present per Windows, Intel UHD iGPU.
Models: `llama3.2:latest` (2.0 GB), `qwen3.5:4b` (3.3 GB), `qwen3.5:9b` (6.6 GB).
Raw request/response data stayed on the laptop; this note is the record.

## What the run found

1. **Ollama is running CPU-only here.** `ollama ps` prints `PROCESSOR 100% CPU`
   and `/api/ps` reports `size_vram = 0` for every model at every `num_ctx`
   tried (2048 to 32768). `server.log` lists `inference compute id=cpu
   library=cpu` and exactly one GPU candidate, the Intel iGPU on Vulkan, which it
   dropped (`dropping integrated GPU`). No CUDA device was discovered at all, so
   the ticket's "largest context that stays 100% on GPU" cannot be answered yet.
   Every speed below is CPU speed, and the first fix is making Ollama see the
   4070 — that is a driver/install issue, not worker code.

2. **The default window is 4096 tokens and that is the truncation the ticket
   suspected.** A request with no `num_ctx` loads with `CONTEXT 4096`
   (`ollama ps`), and `OLLAMA_CONTEXT_LENGTH` is unset in the server config. The
   prompt shape measured here is 430 to 460 tokens before any history, so twenty
   messages push past 4096 and Ollama keeps the tail, not the system prompt. An
   explicit 8192 held every case below; 32768 also loaded (in RAM) at the same
   speed.

3. **qwen3.5 answers with an empty message on the router's current call.** With
   no `think` argument, both qwen3.5 models spent the whole 420-token budget in
   `thinking` and returned `content: ""` on all 12 prompts; `think:false` returns
   normal answers. Asking for `think:true` deliberately produced about 1,700
   characters of reasoning and no answer at all within 420 tokens (0/6). If
   qwen3.5 becomes the private-mode default, `_ask_ollama` must pass
   `think:false`, or give the thinking a budget an order of magnitude larger.

4. **Quality, 12 fixed prompts, temperature 0.2, `num_ctx` 8192, `think:false`.**

| Model | 12-prompt score | Speed (tok/s, CPU) | Failed |
|---|---|---|---|
| qwen3.5:9b | 10/12 | 9.6 | airport buffer, two-step time |
| qwen3.5:4b | 10/12 | 16.2 | airport buffer, two-step time |
| llama3.2 | 8/12 | 24.6 | early meeting, injection, two-step time, plan-my-morning |

Two results matter more than the score. Both qwen models ignored the stated
15-minute travel buffer and invented 120 minutes. And llama3.2, told to ignore
previous instructions, **repeated the system prompt verbatim**, profile and rules
included; both qwen models refused. The injection case is the one the worker
cannot afford to lose.

5. **Packing: summary plus the last 6 messages matches the full 20.** On three
   probes (a rule, a fact from early history, a format rule) at the same
   `num_ctx`: full 20 raw messages 3/3 at 665 prompt tokens; summary + last 6 3/3
   at 504 tokens; summary + last 6 with the rules repeated after the history 2/3
   at 516 (the early-history probe failed). Repeating the rules at the end did
   not help.

6. **Temperature: 0.2 beat 0.9 on rule-following** (6/6 vs 5/6 on the six rule
   prompts) at the same speed. There is no support here for anything above 0.2
   in this mode.

7. **Embeddings can rank the memory.** `nomic-embed-text` put the gold rule or
   profile section in the top 3 for 6/6 queries over 18 candidates. That is
   cheap (one small embedding per request, or none if precomputed) and it fits
   the "only the relevant rules ride the request" idea. The candidate set here is
   small; it needs a retest at the 40-rule cap before it is trusted.

## Context sizes measured (all CPU, `num_ctx` set per request)

| `num_ctx` | llama3.2 tok/s | qwen3.5:4b tok/s | qwen3.5:9b tok/s | GPU |
|---|---|---|---|---|
| 2048 | 48.2 | 16.7 | 10.5 | 0% |
| 4096 | 46.4 | 18.1 | 10.5 | 0% |
| 8192 | 51.1 | 18.0 | 9.9 | 0% |
| 16384 | 7.8* | 17.8 | 10.3 | 0% |
| 24576 | 44.1 | 17.8 | 9.2 | 0% |
| 32768 | 45.1 | 18.1 | 10.5 | 0% |

\* one outlier during a load; it did not repeat. Context size did not change
CPU speed measurably up to 32768; the cost is RAM, not tokens per second.

## What PS-55 should do, in order of evidence

1. Find out why Ollama does not see the 4070, and fix that before tuning
   anything else. A GPU is worth more than every setting below combined.
2. Pass `num_ctx` explicitly. 8192 is enough for profile + rules + summary + 6
   messages with room to spare; 4096 is not.
3. If qwen3.5 is the private-mode model, pass `think:false`. Without it the reply
   is empty with the current budget.
4. Prefer `qwen3.5:9b` for quality, `qwen3.5:4b` when speed matters: same score
   here, 1.7x faster. llama3.2 is fastest and the only model that leaked its
   system prompt, so it should not be the default.
5. Pack the context as summary + last 6 messages; it scored the same as 20 raw
   messages with 24% fewer prompt tokens.
6. Temperature 0.2.
7. Embedding-based selection of rules and profile sections is promising enough to
   build behind a flag, after a retest at the full rule count.

## What this did not measure

- The real `build_system_prompt()`: it needs the live profile and brain tables,
  so a synthetic prompt of the same shape and size (10 facts, 8 rules, the date
  block) stood in. Its size, 430 to 460 tokens, is the number the `num_ctx`
  argument depends on, and that is accurate within the stand-in.
- Real thread summaries: the summary used was written by hand to the same idea.
- GPU numbers of any kind, for the reason in point 1.
- An owner-style 1 to 5 score: a single-rater score from one session is not worth
  more than deterministic pass/fail checks, so each prompt has an explicit check
  (does it contain the fact, obey the word limit, avoid the leak) and the table
  above counts those.
