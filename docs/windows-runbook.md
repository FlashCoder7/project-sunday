# Windows runbook — the worker in Docker

The worker moved off the Mac because the Mac is not always on. It now runs in a
Docker Desktop container on the Windows laptop, which stays on. Ollama runs
**natively** on Windows (CUDA) and the container talks to it over
`host.docker.internal:11434`.

The Mac path still exists and is still supported as a fallback — see
[Rollback](#rollback-to-the-mac). Nothing here deletes
`apps/worker/com.projectsunday.worker.plist` or `run_worker.sh`.

---

## 0. What runs where

| Piece | Runs | Notes |
|---|---|---|
| Next.js PWA | Vercel | unchanged |
| Supabase | hosted | unchanged |
| Worker | **Docker container, Windows laptop** | this document |
| Ollama | **native on Windows** | not containerised: the GPU is the point |
| Worker (fallback) | Mac, `launchd` | see Rollback |

Secrets do **not** live in the image or in the repo. They are:

- `apps/worker/.env` — Supabase URL and service-role key, `GEMINI_API_KEY`, and
  the optional `GROQ_API_KEY`, `TAVNSW`/`TFNSW_API_KEY`,
  `OPENROUTESERVICE_API_KEY`, `NTFY_TOPIC`, `TAVILY_API_KEY`. Copied by hand.
- `apps/worker/credentials.json`, `apps/worker/token_calendar.json`,
  `apps/worker/token_gmail.json` — Google OAuth. Copied by hand.

Copy them by hand, over the network you trust, and never through git, chat, a
screenshot or a paste into a ticket. All of them are in `.gitignore` and in
`.dockerignore`; if either list loses one of those lines, the secret ends up in
an image layer and `docker history --no-trunc` will print it.

**Copying them from a Mac over USB carries junk with them.** macOS writes an
AppleDouble companion beside every file — `._.env`, `._credentials.json`,
`._token_calendar.json`. They are mostly binary resource forks, they match no
rule for the file they shadow, and the build context is `apps/worker`, so
without the `._*` line in both ignore lists `docker build` keeps them. Delete
them before the first `up`:

```powershell
Get-ChildItem -Recurse -Force -Filter '._*' | Remove-Item -Force
```

Then **delete the USB copy itself**. The originals and the copy are identical
unless the copy is removed, and the next person to plug the stick in has no way
to know which is current.

---

## 1. One-time install

1. **Docker Desktop** — WSL 2 backend, then Settings → General → **Start Docker
   Desktop when you sign in**, and Settings → Resources → WSL integration on.
   Without the first, nothing restarts after a reboot and the worker is silently
   gone until someone opens Docker.

   It installs **per user**, into `%LocalAppData%\Programs\DockerDesktop`, not
   into `C:\Program Files` — the installer offers no system-wide option, so
   there is nothing to accept and no admin prompt to expect.

   On this laptop the Run entry that setting writes did not fire, so autostart
   is backed by a shortcut as well: `Win+R` → `shell:startup`, then put a Docker
   Desktop shortcut in the folder that opens. Both, not either — the setting has
   already failed once here, and a container that was never started is
   indistinguishable from one that crashed until you look.

2. **Git for Windows** — the clone is how you deploy.
3. **Ollama for Windows** — native install, then pull the models the fallback
   route uses:
   ```
   ollama pull llama3.2:latest
   ```
   The worker only uses Ollama when the Gemini tiers are exhausted, so a missing
   model degrades a busy day, not a normal one. `main.py` prints what it found at
   startup and says so plainly if the model is absent.
4. **Cap WSL's memory.** Docker Desktop runs in WSL 2 and will otherwise take
   half the laptop's RAM. Create `%UserProfile%\.wslconfig`:
   ```
   [wsl2]
   memory=4GB
   ```
   Then `wsl --shutdown` (this stops Docker; reopen Docker Desktop afterwards).
5. **Clone** (main only — this is a runtime clone, not a development one). The
   location is up to you; this document uses `D:\dev\project-sunday` throughout,
   so pick that unless you have a reason not to:
   ```powershell
   mkdir D:\dev -Force
   git clone https://github.com/FlashCoder7/project-sunday.git D:\dev\project-sunday
   ```

---

## 2. First start

1. Copy the three Google files and `.env` into `D:\dev\project-sunday\apps\worker\`,
   and delete any `._*` files the copy brought with it (§0).
   They must exist **before** the first `up`: these are bind mounts, and Docker
   creates a *directory* at the mount point when the source is missing, which
   then fails the container with "is a directory" and is confusing to undo.
2. Check Ollama is up and the container can see it:
   ```
   curl http://localhost:11434/api/version
   ```
3. Build and start, from `D:\dev\project-sunday`, in **PowerShell**:
   ```powershell
   $env:GIT_SHA = (git rev-parse --short HEAD); docker compose up -d --build
   ```
   The first half is not decoration. `docker-compose.yml` passes `GIT_SHA` as a
   build arg and `version.py` stamps it into the banner and the heartbeat, so
   this line is what makes "is the deployed code the merged code?" a lookup.
   The line it replaces was `set GIT_SHA=%COMPUTERNAME%`: `set` is cmd-only, so
   pasted into PowerShell it set nothing at all, and run in cmd it stamped the
   PC's name where the commit should be.
4. Watch the first minute. The startup banner is deliberately loud — it states
   the version, whether Google tokens are valid, whether the ntfy topic is set,
   whether TfNSW and OpenRouteService answer, and which Ollama models exist:
   ```
   docker compose logs -f worker
   ```
   Look for `[worker] ready. Listening for messages, approvals, and scheduled jobs.`
5. Confirm health, which is the age of the heartbeat file rather than "is a
   process running":
   ```
   docker compose ps
   ```
   `STATUS` should read `Up ... (healthy)`. `unhealthy` means the poll loop
   stopped touching its file — check the logs for a hung Supabase call or a
   crash loop.

Scheduled jobs are read from `scheduled_jobs` in Supabase, so they need no
Windows setup. The watchdog (pg_cron → ntfy) is unchanged and still watches the
`mac_heartbeat` row the worker writes; the row is named for the Mac but it is the
worker's heartbeat wherever it runs.

`mac_heartbeat.mac_name` is `socket.gethostname()`, and compose pins the
container's hostname to `${COMPUTERNAME:-sunday-worker}`, so the Health page names
the laptop rather than a container id that changes on every rebuild.

---

## 3. Update

```powershell
cd D:\dev\project-sunday
git pull
$env:GIT_SHA = (git rev-parse --short HEAD); docker compose up -d --build
docker compose logs --tail 40 worker
```

The first log line carries the version and `GIT_SHA`, so "did the update
actually deploy?" is answered by reading it rather than by inferring from bugs
that persist.

Nothing is stored inside the container. `./data`, the token files and `logs/`
are mounts, so `up --build` throws the old container away and keeps every byte
that matters. `docker compose down` does the same; `docker compose down -v` is
not needed here and would only be relevant if a named volume existed.

---

## 4. Logs

```
docker compose logs -f worker            # follow
docker compose logs --tail 200 worker    # last 200 lines
docker compose logs --since 2h worker    # since a point in time
```

The worker prints to stdout (`PYTHONUNBUFFERED=1`), so `docker compose logs` is
the real log. `apps/worker/logs/` is mounted for parity with the Mac checkout
and is not where the interesting output goes. Docker's JSON log is capped at
3 × 10 MB by `docker-compose.yml`; on a machine that stays on for months,
uncapped it would fill the disk.

Agent traces are not in the log at all — every step of every answer is a row in
`agent_turns`, read back in the app at **More → Traces**.

---

## 5. When the GPU is not being used

The card is only useful if the driver started. Ollama does not guess: if the
NVIDIA device failed to start in Windows, it discovers the CPU alone and every
answer is several times slower, with no error anywhere in the app. This laptop
has already had exactly that.

**Symptom.** `ollama ps` prints `PROCESSOR 100% CPU` for every model, and
`%LocalAppData%\Ollama\server.log` has an `inference compute` line with
`id=cpu` and no `library=CUDA` line. NVIDIA Control Panel saying **"NVIDIA
Display settings are not available. You are not currently using a display
attached to an NVIDIA GPU"** is *not* the fault: the panel is driven by the
Intel iGPU in hybrid mode, and the card still computes. Ignore that message and
check the device instead.

**Diagnose**, in PowerShell:

```powershell
Get-PnpDevice -Class Display | Format-Table Status,Problem,FriendlyName
```

Healthy is two rows: `OK` / `CM_PROB_NONE` for both Intel and NVIDIA. The
failure is `Error` / `CM_PROB_FAILED_POST_START` on the NVIDIA row — Device
Manager calls that code 31, "Windows cannot load the drivers required for this
device". `Get-CimInstance Win32_VideoController` shows the same device with
`Status: Error`.

**Repair without a reboot.** Find the instance id, then restart just that
device from an **administrator** PowerShell:

```powershell
Get-PnpDevice -Class Display |
  Where-Object FriendlyName -like '*NVIDIA*' |
  Select-Object -ExpandProperty InstanceId

pnputil /restart-device "PCI\VEN_10DE&DEV_2860&SUBSYS_14D31043&REV_A1\4&12188986&0&0008"
```

Use the id the first command prints — the one above is this laptop's. It
restarts the card, not the display, so the screen does not blink. Re-run the
`Get-PnpDevice` line: the NVIDIA row must say `OK` / `CM_PROB_NONE`.

**Ollama caches its discovery at startup**, so a repaired device is still
invisible to the running server. Quit Ollama from the tray (or
`Stop-Process -Name 'ollama app','ollama'`) and start it again:

```powershell
Start-Process "$env:LOCALAPPDATA\Programs\Ollama\ollama app.exe"
```

**Verify, and do not skip this step.** Both of these must be true before you
believe it:

```powershell
curl http://localhost:11434/api/ps      # "size_vram" is non-zero
Select-String -Path "$env:LOCALAPPDATA\Ollama\server.log" -Pattern 'library=CUDA' | Select-Object -Last 1
```

The log line should name the card:
`library=CUDA compute=8.9 name=CUDA0 description="NVIDIA GeForce RTX 4070 Laptop
GPU"`. `compute=8.9` is Ada; a CUDA line with no description would be worse.

**If code 31 comes back**, the driver installation is damaged rather than the
card: reinstall the current NVIDIA laptop driver cleanly (DDU in safe mode, then
the driver), which needs admin and a reboot. Restarting the device is the
quick recovery; a reinstall is the fix.

## 6. What fits on the 8 GB card

Windows keeps about 1.7 GB of the card, so Ollama gets roughly 6.3 GB. The
number to watch is `size` in `ollama ps` — weights plus the KV cache for the
`num_ctx` in use — not the file size in `ollama list`. That listing said 9.0 GB
for `qwen3.5:9b-mtp-q4_K_M` while it loaded at 2.0 GB, so the listing is not a
VRAM estimate.

Measured on 2026-11-30, a fresh server, one small request per row, 32 tokens
generated:

| Model | Largest context fully in VRAM | tok/s there | Next size up | That row |
|---|---|---|---|---|
| `llama3.2` | 32768 (5.9 GB) | 106 | 36864 | 91% on GPU, 82 tok/s |
| `qwen3.5:4b` | 65536 (5.2 GB) | 72 | 131072 | 65% on GPU, 32 tok/s |
| `qwen3.5:9b` | 4096 (5.6 GB) | 43 | 8192 | 88% on GPU, 36 tok/s |

So: a 4B model can carry a very large window and stay entirely on the card; the
9B is at the edge at 4k and loses about a fifth of its speed by 8k. The rule is
to keep `size` under about 6.3 GB. Once it goes over, Ollama spills the remainder
to RAM and speed falls roughly in step with the GPU share — 72 tok/s at 100%,
32 tok/s at 65%.

A genuinely larger model (a 14B on 4 bits is about 9 GB of weights) cannot be
fully resident on this card at any useful context. It will still run, at perhaps
a quarter to a third of its weights on the CPU, which puts it in the high 20s to
low 30s tok/s for 8k — around where the 9B sits now, but with better answers. If
that is ever the goal, quantise it smaller and keep `num_ctx` at 4096, and check
`ollama ps` rather than assuming it fits.

## 7. When something is wrong

| Symptom | Look at |
|---|---|
| `unhealthy` but `Up` | `docker compose logs worker` for a stuck `[poll]` or a 401 loop; the loop touches its heartbeat every 2s, so a gap means it is wedged |
| Container restarting | `docker compose logs --tail 100 worker`. `sys.exit(1)` on a dead background task is by design — the restart is the recovery, but the *reason* is in the log above it |
| `[worker] Ollama: ✗ (not reachable)` | Ollama not running on the host, or `OLLAMA_HOST` changed. `curl http://localhost:11434/api/version` on Windows; inside the container it must be `http://host.docker.internal:11434` |
| Google `✗ (re-auth needed)` | Tokens expired. Run `python3 auth_setup.py` **on the Mac** (it is the only place the browser flow is allowed to run), then copy the refreshed `token_*.json` files across and restart |
| `KEYERROR`/`KeyError` at startup on `SUPABASE_URL` | `.env` missing or not mounted. `config.py` reads those at import time and fails immediately, which is the intended behaviour |
| Everything answers "budget exhausted" | That is the cascade working, not a fault. Check whether the daily caps in `config.py` were actually exhausted, or whether a provider key is missing |

`docker compose exec worker python -c "..."` works for a quick probe — the
image has a Python interpreter but no `ps`, `grep` or shell utilities.

---

## 8. Rollback to the Mac

The Mac path was kept working on purpose. To go back:

1. On the Windows laptop: `docker compose down`. Optionally
   Settings → General → untick "Start Docker Desktop when you sign in", so it
   does not come back on its own.
2. On the Mac, in `~/Developer/project-sunday` (formerly
   `~/Projects/PersonalAI`; the symlink keeps the plist's paths valid):
   ```
   git pull
   launchctl load ~/Library/LaunchAgents/com.projectsunday.worker.plist
   ```
3. Confirm the Mac worker is the one writing heartbeats — only one worker should
   run at a time. Two workers both poll `messages` and both claim work; the
   `claimed_by` guard makes that mostly safe rather than correct, so do not leave
   both up "just in case".

No data migration is involved: all state is in Supabase. The only thing the
laptop holds is the container, its logs and `./data`.

---

## 9. Local hub scripts

> **Not yet.** These are for after the database moves to the laptop
> (`docs/design/local-hub.md`). Today the worker uses the hosted database, so
> rebuild it with `docker compose up -d --build` only and do not run
> `start-hub.ps1` (it starts a local database nothing reads).

These scripts in `scripts/windows/` run the local hub and its watchdog on
Windows. None of them contains a password, token, URL or clone path. Run them
from the repo folder in PowerShell. If you schedule them, use the full path of
your clone; the task keeps that path on Windows, not in git.

### Start the hub

`start-hub.ps1` starts Docker Desktop if it is not running, waits for the
Docker engine, runs `supabase start`, then builds and starts the worker with
`docker compose up -d --build`. It sets `GIT_SHA` from the current commit so the
worker's first log line and heartbeat match the checkout.

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\windows\start-hub.ps1
```

To run it at sign-in, register a task from the repo folder (use an
administrator PowerShell if Windows asks):

```powershell
$repo = (Get-Location).Path
$action = New-ScheduledTaskAction -Execute "powershell.exe" `
  -Argument "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$repo\scripts\windows\start-hub.ps1`""
$trigger = New-ScheduledTaskTrigger -AtLogOn
Register-ScheduledTask -TaskName "Sunday local hub" -Action $action -Trigger $trigger
```

The worker still needs `apps/worker/.env` and the Google token files before
first start (see §0 and §2).

### Nightly database backup

`backup-db.ps1` runs `pg_dump` against the local database and writes a plain
SQL file named `sunday-YYYYMMDD-HHmmss.sql`. It deletes only `sunday-*.sql`
files older than 14 days. It reads the database password from the
`PGPASSWORD` environment variable and never stores it.

1. Install the PostgreSQL client tools so `pg_dump` and `psql` are on PATH.
2. Set `PGPASSWORD` as a Windows user environment variable (System Properties →
   Environment Variables). Do not put the password in a script, `.env.example`
   or the repo. Open a new PowerShell window after setting it.
3. Choose a backup folder. In this example it is under your user profile; any
   folder you control works:
   ```powershell
   $backupDir = Join-Path $env:USERPROFILE "SundayBackups"
   powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\windows\backup-db.ps1 -BackupDir $backupDir
   ```
   You can set `SUNDAY_BACKUP_DIR` instead of passing `-BackupDir`.
4. Schedule it nightly (register the task as a user whose environment has
   `PGPASSWORD`):
   ```powershell
   $repo = (Get-Location).Path
   $backupDir = Join-Path $env:USERPROFILE "SundayBackups"
   $action = New-ScheduledTaskAction -Execute "powershell.exe" `
     -Argument "-NoProfile -ExecutionPolicy Bypass -File `"$repo\scripts\windows\backup-db.ps1`" -BackupDir `"$backupDir`""
   $trigger = New-ScheduledTaskTrigger -Daily -At 2:30am
   Register-ScheduledTask -TaskName "Sunday DB backup" -Action $action -Trigger $trigger
   ```

To restore a dump, stop the worker, use a fresh local database (`supabase
start`), and run `psql` with the same `PGPASSWORD` environment variable:

```powershell
psql --host 127.0.0.1 --port 58322 --username postgres --dbname postgres --file "$backupDir\sunday-YYYYMMDD-HHmmss.sql"
```

The dump includes the `public` and `auth` schemas. Do not restore over a
database that is in use. The default port and database match
`supabase/config.toml`; use `PGHOST`, `PGPORT`, `PGUSER` or `PGDATABASE` to
change them.

### External healthcheck ping

`ping-healthcheck.ps1` sends one HTTPS GET to `HEALTHCHECK_PING_URL` from
`apps/worker/.env` (or the root `.env` if the worker file is absent) and never
prints the URL. Add the variable to `apps/worker/.env` with a free uptime
service's ping URL. The URL is a secret, so keep the real value out of git.

Test it once, then schedule it every minute:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\windows\ping-healthcheck.ps1

$repo = (Get-Location).Path
$action = New-ScheduledTaskAction -Execute "powershell.exe" `
  -Argument "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$repo\scripts\windows\ping-healthcheck.ps1`""
$trigger = New-ScheduledTaskTrigger -Once -At (Get-Date) `
  -RepetitionInterval (New-TimeSpan -Minutes 1) `
  -RepetitionDuration (New-TimeSpan -Days 3650)
Register-ScheduledTask -TaskName "Sunday healthcheck ping" -Action $action -Trigger $trigger
```

The script exits 0 on a 2xx response and 1 on any failure. If the URL is
missing or is not `https`, it exits with an error and sends nothing.

### GPU watchdog

`gpu-watchdog.ps1` checks for five problems and sends an ntfy alert for each
one: the NVIDIA display device is missing or failed (Device Manager code 31),
Ollama is not answering on its local API, a loaded Ollama model is on CPU
(`size_vram` is 0), the worker container is not running and healthy, or the C:
drive has less than 5 GB free. It reads `NTFY_TOPIC` from `apps/worker/.env`
and never prints the topic. One alert is sent per problem per 6 hours; the
last-sent times are kept in `%LOCALAPPDATA%\Sunday\gpu-watchdog-state.json`,
outside the repo. Add `-DryRun` to print what it would send without calling
ntfy or changing the state file.

Run it once by hand, then schedule it every 5 minutes:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\windows\gpu-watchdog.ps1

$repo = (Get-Location).Path
$action = New-ScheduledTaskAction -Execute "powershell.exe" `
  -Argument "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$repo\scripts\windows\gpu-watchdog.ps1`""
$trigger = New-ScheduledTaskTrigger -Once -At (Get-Date) `
  -RepetitionInterval (New-TimeSpan -Minutes 5) `
  -RepetitionDuration (New-TimeSpan -Days 3650)
Register-ScheduledTask -TaskName "Sunday GPU watchdog" -Action $action -Trigger $trigger
```

To remove the scheduled task and its alert history:

```powershell
Unregister-ScheduledTask -TaskName "Sunday GPU watchdog" -Confirm:$false
Remove-Item -LiteralPath (Join-Path $env:LOCALAPPDATA "Sunday\gpu-watchdog-state.json") -ErrorAction SilentlyContinue
```
