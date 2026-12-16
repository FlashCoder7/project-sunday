# Local hub: Sunday's database moves to the laptop

Decided 2026-12-16. Supabase's free plan allows two active projects and both are
Bina's, so the hosted Sunday project was paused and could not be resumed. The
database now lives on the Windows laptop. Public repo: no personal data, hostnames,
keys, tailnet names or connection strings in this file, in PRs or in issues.

## Data (done 2026-12-16)
Dumped from the hosted project to `D:\backups` (schema, public data, auth data;
about 1.4 MB). Restore, in order, into the fresh local stack:
1. `supabase start` (trimmed: database, auth, API, realtime; see below).
2. Public schema file, then `auth` data file, then public data file, the data
   loaded with `SET session_replication_role = replica;` because `action_queue`,
   `brain_directives` and `travel_requests/plans` have circular foreign keys.
3. Compare with a replay of `supabase/migrations/` on a second empty database:
   any table or function present only in the dump is dashboard drift (ROADMAP
   known issue 2); record it and add a migration for it.
4. `cron` jobs are not in the dump; the migrations create them. Confirm
   `board_fetch`, the scheduler rows and the heartbeat watchdog after restore.

## Stack
- Docker on `D:`; exclude services Sunday does not use (storage, studio, edge
  runtime, logging) to save about 1 GB of RAM.
- Containers use `restart: unless-stopped`; Docker Desktop itself is started at
  sign-in by a scheduled task that retries (its own autostart has failed before).
- Nightly `pg_dump` to `D:\backups`, 14 days kept; the restore command is in the
  runbook and tested once.

## Worker (issue 59) and phone (issue 64)
- Worker reads the local URL and keys from its `.env`; heartbeat, briefing and
  `board_fetch` verified; `budget_gate.py` untouched.
- Phone reaches the app and the API over Tailscale HTTPS (`tailscale serve`),
  because an installed PWA needs HTTPS and the browser talks to both. Web login is
  email and password, so no Google redirect change. The Vercel project stops
  auto-deploying (it also ends the build-limit failures); keep or retire the page.
- On-demand worker and model (PS-66): the database is always on; the worker is
  light, the model unloads after a short keep-alive.

## Alerts
The watchdog inside the database cannot report that the laptop is down. Add an
external ping (the worker calls a free heartbeat URL each minute) that alerts the
phone by email or ntfy when the pings stop.

## Who does what
- Claude: restore and verification, drift migration, review, plan.
- Freebuff (`agent-freebuff`): backup script, autostart task, ping script, runbook.
- Owner or the laptop session: installs (Supabase CLI, Tailscale), Tailscale sign-in,
  dashboard clicks.
