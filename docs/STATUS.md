# Project Sunday status

Start every session here, then check it against the live state (heartbeat, `origin/main`, open PRs).
Updated 2026-12-17 by the lead.

## Live
- **Web (Vercel):** builds from `main` on every merge.
- **Database (Supabase, hosted):** migrations up to `20261217140000_overdue_push` applied.
- **Worker (Windows laptop, Docker):** heartbeat `3afc224` (#141). **Behind main.**

## Merged but not running until the worker is redeployed
#142 fast model for short messages · #147 overdue push · #148 chat slow/failed line, Health worker card · #149 calendar refresh after approval · #153 hub-script stderr fix · #155 Health errors, Board thumbs, QA sweep, scope-chip contrast.
Web-only changes in these are live already; the worker parts are not.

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
- **#142** reply times: no real measurement yet; record them from `smoke-chat.ps1` here.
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
