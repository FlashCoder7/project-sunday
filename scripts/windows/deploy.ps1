#requires -Version 5.1
<#
.SYNOPSIS
Deploy the worker: pull main, rebuild, and confirm the heartbeat runs main HEAD.
Use this for every rebuild. Exit 0 only when the heartbeat version matches.
#>
[CmdletBinding()]
param([int]$WaitSeconds = 180)
Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"
. (Join-Path $PSScriptRoot "sunday-env.ps1")
$repo = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
Push-Location $repo
try {
    $env_ = Read-SundayEnv (Join-Path $repo "apps\worker\.env")
    foreach ($step in @(@("fetch", "origin"), @("checkout", "main"), @("pull", "--ff-only", "origin", "main"))) {
        $r = Invoke-Native git $step
        if ($r.ExitCode -ne 0) { $r.Output; throw "git $($step -join ' ') failed." }
    }
    $sha = ((Invoke-Native git @("rev-parse", "--short", "HEAD")).Output -join "").Trim()
    $env:GIT_SHA = $sha
    Write-Output "Deploying $sha ..."
    $up = Invoke-Native docker @("compose", "up", "-d", "--build")
    if ($up.ExitCode -ne 0) { $up.Output | Select-Object -Last 30; throw "docker compose up failed." }

    $deadline = (Get-Date).AddSeconds($WaitSeconds)
    $hb = $null
    while ((Get-Date) -lt $deadline) {
        Start-Sleep -Seconds 10
        $hb = @(Invoke-SundayRest $env_ GET "mac_heartbeat?select=version,last_seen&id=eq.1")[0]
        if ($hb -and $hb.version -eq $sha) { break }
    }
    Write-Output "Heartbeat version: $($hb.version)  last seen: $($hb.last_seen)  main HEAD: $sha"
    if (-not $hb -or $hb.version -ne $sha) { throw "Heartbeat does not match main HEAD after $WaitSeconds s." }
    Write-Output "OK: the live worker runs main HEAD. Next: scripts\windows\smoke-chat.ps1"
} finally { Pop-Location }
