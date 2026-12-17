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

function Wait-ForDockerEngine {
    $deadline = (Get-Date).AddSeconds($WaitSeconds)
    while ((Get-Date) -lt $deadline) {
        & docker info *> $null
        if ($LASTEXITCODE -eq 0) { return }
        Start-Sleep -Seconds 3
    }
    throw "The Docker engine did not become ready within $WaitSeconds seconds."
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
    & supabase start *> $null
    if ($LASTEXITCODE -ne 0) {
        throw "supabase start failed. Run 'supabase start' in the repo folder to see the error."
    }

    if (Get-Command git -ErrorAction SilentlyContinue) {
        $sha = & git rev-parse --short HEAD 2>$null
        if ($LASTEXITCODE -eq 0 -and $sha) {
            $env:GIT_SHA = $sha.Trim()
        }
    }

    Write-Output "Starting the worker..."
    & docker compose up -d --build
    if ($LASTEXITCODE -ne 0) {
        throw "docker compose up failed with exit code $LASTEXITCODE."
    }
    & docker compose ps
} finally {
    Pop-Location
}
