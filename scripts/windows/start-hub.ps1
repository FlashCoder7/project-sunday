#requires -Version 5.1
<#
.SYNOPSIS
Start the local Project Sunday hub: Docker Desktop, Supabase, and the worker.

.DESCRIPTION
Starts Docker Desktop if it is not already running, waits for the Docker engine,
starts the local Supabase stack, then builds and starts the worker container.
No secrets are stored in this file; the worker reads its own apps/worker/.env.
#>
[CmdletBinding()]
param(
    [int]$WaitSeconds = 240
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$repoRoot = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
if (-not (Test-Path -LiteralPath (Join-Path $repoRoot "docker-compose.yml"))) {
    throw "docker-compose.yml was not found above scripts\windows. Run this script from a clone of the repository."
}

# Native tools can write to stderr even on a probe or a successful run. With
# $ErrorActionPreference = "Stop", Windows PowerShell 5.1 turns redirected
# stderr into a terminating NativeCommandError. Run native tools with
# Continue and pass back the exit code and output so callers decide what is fatal.
function Invoke-Native {
    param(
        [Parameter(Mandatory = $true)][string]$FilePath,
        [string[]]$Arguments = @()
    )
    $previous = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    try {
        $output = & $FilePath @Arguments 2>&1
        $code = $LASTEXITCODE
    } finally {
        $ErrorActionPreference = $previous
    }
    [pscustomobject]@{ ExitCode = $code; Output = @($output) }
}

function Wait-ForDockerEngine {
    $deadline = (Get-Date).AddSeconds($WaitSeconds)
    while ((Get-Date) -lt $deadline) {
        $probe = Invoke-Native docker @("info")
        if ($probe.ExitCode -eq 0) { return }
        Start-Sleep -Seconds 3
    }
    throw "The Docker engine did not become ready within $WaitSeconds seconds."
}

if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
    throw "The Docker CLI was not found on PATH. Install Docker Desktop first; see docs/windows-runbook.md."
}

if (-not (Get-Process -Name "Docker Desktop" -ErrorAction SilentlyContinue)) {
    $candidates = @(
        (Join-Path $env:ProgramFiles "Docker\Docker\Docker Desktop.exe"),
        (Join-Path $env:LOCALAPPDATA "Programs\DockerDesktop\Docker Desktop.exe"),
        (Join-Path $env:LOCALAPPDATA "Docker\Docker Desktop.exe")
    )
    $dockerDesktop = $candidates | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
    if (-not $dockerDesktop) {
        throw "Docker Desktop was not found. Install it first; see docs/windows-runbook.md."
    }
    Write-Output "Starting Docker Desktop..."
    Start-Process -FilePath $dockerDesktop
}

Write-Output "Waiting for the Docker engine..."
Wait-ForDockerEngine

if (-not (Get-Command supabase -ErrorAction SilentlyContinue)) {
    throw "The Supabase CLI was not found on PATH. Install it first; see docs/design/local-hub.md."
}

Push-Location $repoRoot
try {
    Write-Output "Starting the local Supabase stack..."
    $supa = Invoke-Native supabase @("start")
    if ($supa.ExitCode -ne 0) {
        $supa.Output | ForEach-Object { [Console]::Error.WriteLine($_.ToString()) }
        throw "supabase start failed with exit code $($supa.ExitCode). Run 'supabase start' in the repo folder to see the error."
    }

    if (Get-Command git -ErrorAction SilentlyContinue) {
        $git = Invoke-Native git @("rev-parse", "--short", "HEAD")
        $sha = ($git.Output | Out-String).Trim()
        if ($git.ExitCode -eq 0 -and $sha) {
            $env:GIT_SHA = $sha
        }
    }

    Write-Output "Starting the worker..."
    $up = Invoke-Native docker @("compose", "up", "-d", "--build")
    if ($up.ExitCode -ne 0) {
        $up.Output | ForEach-Object { [Console]::Error.WriteLine($_.ToString()) }
        throw "docker compose up failed with exit code $($up.ExitCode)."
    }

    $status = Invoke-Native docker @("compose", "ps")
    if ($status.ExitCode -ne 0) {
        $status.Output | ForEach-Object { [Console]::Error.WriteLine($_.ToString()) }
        throw "docker compose ps failed with exit code $($status.ExitCode)."
    }
    $status.Output | ForEach-Object { Write-Output $_ }
} finally {
    Pop-Location
}
