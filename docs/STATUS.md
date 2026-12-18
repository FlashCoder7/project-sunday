# Project Sunday status

Start every session here, then check it against the live state (heartbeat, `origin/main`, open PRs).
Updated 2026-12-17 by the lead.

## Live
- **Web (Vercel):** builds from `main` on every merge.
- **Database (Supabase, hosted):** migrations up to `20261217140000_overdue_push` applied.
- **Worker (Windows laptop, Docker):** heartbeat `73a8c41` (deployed 2026-12-18 with deploy.ps1, which passed).

## Measured (smoke-chat.ps1, 2026-12-18, worker eb296f4)
| Message | Reply | Model | Model rounds |
|---|---|---|---|
| hi | 6.3 s | Flash-Lite | 1 round, 2.5 s |
| What is on my calendar tomorrow? | 100.1 s | Flash | 2 rounds: 17.4 s + 79.0 s |
After the 30 s cap (#163, worker 7c9a699): hi 4.3 s; calendar question 68.5 s = Flash timed out at 30 s in both rounds, Flash-Lite answered each in 1.5 s.
After the Flash cooldown (#164, worker 91d5617): hi 6.4 s; calendar question 35.9 s (one 30 s Flash timeout on a freshly started worker, then Flash-Lite 3.8 s). Later questions within 5 minutes skip Flash.
On 91d5617 that calendar reply used no tool (it reused an earlier answer). Fixed by #165; on f610812: hi 8.7 s; calendar 39.1 s in 2 rounds with a real calendar_query (30 s of it is the first Flash timeout on a freshly started worker; Lite rounds 1.7 s + 2.0 s).

On 73a8c41 (PS-86 prefetch + PS-87 tool subset): calendar question 33.8 s in **1 round**; Flash-Lite answered in 1.3 s, the other 30 s was the first Flash timeout after restart. Owner chose Flash-Lite by default, Flash only for hard questions (planning, comparing, drafting, long messages, Deep chip).

## How to deploy (laptop, PowerShell, repo folder)
```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\windows\deploy.ps1
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\windows\smoke-chat.ps1
```
`deploy.ps1` exits 0 only when the heartbeat matches main HEAD. `smoke-chat.ps1` sends "hi" and a calendar question into the latest thread and prints reply times. Paste both outputs to the lead.

## Open
- #156–#158 merged via #160 (approval edit, task progress, thinking chip; web, live on Vercel).
- Freebuff next: PS-79 (edit an approval), PS-80 (task progress), PS-78 (thinking chip).
- Lead next: PS-82 speed pack (needs the smoke timings). PS-81 task digest merged; needs the deploy to go live.

## Not verified yet
- **#149** refresh after approval: not yet seen against the real calendar.
- **#147** overdue push: first real run is the next 08:45 Sydney; the phone has no ntfy app, so it shows in the bell only.
- **Budget test** (`test_budget_gate.py`): needs the live database; not run in CI.
- **Windows PowerShell 5.1:** scripts are tested on PowerShell 7.4 (Linux) only.

## Security (owner) — deadline 2026-12-20
These were pasted in chat and must be rotated: database password, app login password, Gemini API key.
Turn on two-factor login for GitHub, Google and Supabase.
| Item | Where | How the lead verifies |
|---|---|---|
| DB password | Supabase → Project Settings → Database → Reset | Worker still connects (heartbeat stays fresh); the old password is gone from all `.env` copies |
| Login password | App login page / Supabase Auth | Owner signs in on the phone with the new one |
| Gemini key | Google AI Studio → create new key, delete old | Update `apps/worker/.env`, run `deploy.ps1` + `smoke-chat.ps1`; a reply from a Gemini model proves the new key |
