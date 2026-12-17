#requires -Version 5.1
<#
.SYNOPSIS
After a deploy: send "hi" and one tool question to Sunday, time each reply,
and check the worker log for errors. The two messages appear in your latest chat
thread. Exit 0 only when both replies arrive and the log shows no Traceback.
#>
[CmdletBinding()]
param([int]$TimeoutSeconds = 150)
Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"
. (Join-Path $PSScriptRoot "sunday-env.ps1")
$repo = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$env_ = Read-SundayEnv (Join-Path $repo "apps\worker\.env")
$last = @(Invoke-SundayRest $env_ GET "messages?select=user_id,thread_id&role=eq.user&order=created_at.desc&limit=1")[0]
if (-not $last) { throw "No earlier user message to take the user and thread from." }
$started = (Get-Date).ToUniversalTime()
$results = @()
foreach ($text in @("hi", "What is on my calendar tomorrow?")) {
    $body = @{ user_id = $last.user_id; role = "user"; content = $text }
    if ($last.thread_id) { $body.thread_id = $last.thread_id }
    $sent = @(Invoke-SundayRest $env_ POST "messages" $body)[0]
    $watch = [Diagnostics.Stopwatch]::StartNew()
    $reply = $null
    while ($watch.Elapsed.TotalSeconds -lt $TimeoutSeconds -and -not $reply) {
        Start-Sleep -Seconds 2
        $q = "messages?select=content,model_used,created_at&user_id=eq.$($last.user_id)&role=eq.assistant&created_at=gt.$([uri]::EscapeDataString($sent.created_at))&order=created_at.asc&limit=1"
        $reply = @(Invoke-SundayRest $env_ GET $q)[0]
    }
    $secs = [math]::Round($watch.Elapsed.TotalSeconds, 1)
    $results += [pscustomobject]@{ Message = $text; Seconds = $(if ($reply) { $secs } else { "TIMEOUT" }); Model = $(if ($reply) { $reply.model_used } else { "-" }) }
}
$results | Format-Table -AutoSize | Out-String | Write-Output
$since = [int][math]::Ceiling(((Get-Date).ToUniversalTime() - $started).TotalSeconds) + 5
Push-Location $repo
try { $log = (Invoke-Native docker @("compose", "logs", "--since", "$($since)s", "worker")).Output } finally { Pop-Location }
Write-Output "Worker log (timing lines):"
$log | Where-Object { $_ -match '\[router\].*replied in|\[loop\] answered in' } | Write-Output
$errors = @($log | Where-Object { $_ -match 'Traceback|\bERROR\b|Exception' })
if ($errors.Count) { Write-Output "Errors in the log:"; $errors | Write-Output }
if ($errors.Count -or ($results | Where-Object { $_.Seconds -eq "TIMEOUT" })) { exit 1 }
Write-Output "Smoke test passed."
