#requires -Version 5.1
<#
.SYNOPSIS
Watch the laptop's GPU, Ollama, worker container and free disk space.

.DESCRIPTION
Checks five things and sends an ntfy alert for each problem:
  - the NVIDIA display device is present and started (Device Manager code 31);
  - Ollama answers on its local API;
  - no loaded Ollama model is running on CPU (size_vram is 0);
  - the worker container is running and healthy;
  - the C: drive has at least MinDiskGB free.

NTFY_TOPIC is read from apps/worker/.env and is never printed or included in
output. One alert is sent per problem per CooldownHours; the last-sent times
live in a state file outside the repo. Native commands run through
Invoke-Native from sunday-env.ps1 so stderr does not throw under
$ErrorActionPreference = "Stop". Use -DryRun to print what would be sent
without calling ntfy or changing the state file.
#>
[CmdletBinding()]
param(
    [string]$EnvFile,
    [string]$OllamaUrl = "http://localhost:11434",
    [string]$NtfyBaseUrl = "https://ntfy.sh",
    [string]$Drive = "C",
    [double]$MinDiskGB = 5,
    [double]$CooldownHours = 6,
    [string]$StateFile,
    [switch]$DryRun
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$scriptDir = $PSScriptRoot
$repoRoot = Split-Path -Parent (Split-Path -Parent $scriptDir)
$envHelper = Join-Path $scriptDir "sunday-env.ps1"
if (-not (Test-Path -LiteralPath $envHelper)) {
    throw "sunday-env.ps1 was not found beside gpu-watchdog.ps1."
}
. $envHelper

if ($CooldownHours -lt 0) { throw "CooldownHours must be 0 or more." }
if ($MinDiskGB -le 0) { throw "MinDiskGB must be greater than 0." }

if ([string]::IsNullOrWhiteSpace($EnvFile)) {
    $EnvFile = Join-Path $repoRoot "apps\worker\.env"
}

if (-not (Test-Path -LiteralPath $EnvFile)) {
    throw "Env file not found: $EnvFile. Add NTFY_TOPIC to apps/worker/.env."
}

if ([string]::IsNullOrWhiteSpace($NtfyBaseUrl)) {
    throw "NtfyBaseUrl is empty."
}

if ([string]::IsNullOrWhiteSpace($StateFile)) {
    $stateDir = Join-Path $env:LOCALAPPDATA "Sunday"
    $StateFile = Join-Path $stateDir "gpu-watchdog-state.json"
}

$topic = ""
foreach ($rawLine in Get-Content -LiteralPath $EnvFile -Encoding UTF8) {
    $line = $rawLine.Trim()
    if (-not $line -or $line.StartsWith("#")) { continue }
    if ($line -match '^(?:export\s+)?NTFY_TOPIC\s*=\s*(.*)$') {
        $value = ($Matches[1] -replace '\s+#.*$', '').Trim()
        if ($value.Length -ge 2 -and (
                ($value.StartsWith('"') -and $value.EndsWith('"')) -or
                ($value.StartsWith("'") -and $value.EndsWith("'"))
            )) {
            $value = $value.Substring(1, $value.Length - 2)
        }
        $topic = $value.Trim()
    }
}
if ([string]::IsNullOrWhiteSpace($topic)) {
    throw "NTFY_TOPIC is missing or empty in $EnvFile."
}

try {
    [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
} catch {
    # Older hosts without TLS 1.2 enum support still try the default protocol.
}

function Get-Prop {
    param($Object, [string]$Name)
    if ($null -eq $Object) { return $null }
    $prop = $Object.PSObject.Properties[$Name]
    if ($null -eq $prop) { return $null }
    return $prop.Value
}

function New-Problem {
    param([string]$Key, [string]$Message)
    [pscustomobject]@{ Key = $Key; Message = $Message }
}

function Get-GpuProblems {
    if (-not (Get-Command Get-PnpDevice -ErrorAction SilentlyContinue)) {
        return @(New-Problem "gpu-check-error" "GPU status could not be read: Get-PnpDevice is not available.")
    }
    try {
        $devices = @(Get-PnpDevice -Class Display -ErrorAction Stop | Where-Object { [string]$_.FriendlyName -like "*NVIDIA*" })
    } catch {
        return @(New-Problem "gpu-check-error" "GPU status could not be read from Get-PnpDevice.")
    }
    if ($devices.Count -eq 0) {
        return @(New-Problem "gpu-missing" "NVIDIA display device was not found.")
    }
    $found = @()
    foreach ($dev in $devices) {
        $status = [string](Get-Prop $dev "Status")
        $problem = [string](Get-Prop $dev "Problem")
        $name = [string](Get-Prop $dev "FriendlyName")
        $badProblem = $problem -and $problem -ne "CM_PROB_NONE" -and $problem -ne "0"
        if ($status -ne "OK" -or $badProblem) {
            $detail = if ($problem -eq "CM_PROB_FAILED_POST_START") {
                "CM_PROB_FAILED_POST_START, Device Manager code 31"
            } elseif ($problem) {
                $problem
            } else {
                "status $status"
            }
            $found += New-Problem "gpu-failed" "NVIDIA device failed ($detail): $name"
        }
    }
    return $found
}

function Get-OllamaProblems {
    $base = $OllamaUrl.TrimEnd("/")
    $problems = @()
    try {
        $null = Invoke-RestMethod -Uri "$base/api/version" -Method Get -TimeoutSec 5 -ErrorAction Stop
    } catch {
        return @(New-Problem "ollama-down" "Ollama is not answering at $base.")
    }
    try {
        $ps = Invoke-RestMethod -Uri "$base/api/ps" -Method Get -TimeoutSec 5 -ErrorAction Stop
        $models = @()
        $modelsProp = Get-Prop $ps "models"
        if ($null -ne $modelsProp) { $models = @($modelsProp) }
        foreach ($model in $models) {
            if ($null -eq $model) { continue }
            $name = [string](Get-Prop $model "name")
            if ([string]::IsNullOrWhiteSpace($name)) { $name = "unknown model" }
            $vramProp = $model.PSObject.Properties["size_vram"]
            if ($null -eq $vramProp) { continue }
            $vram = 0
            try { $vram = [int64]$vramProp.Value } catch { continue }
            if ($vram -eq 0) {
                $problems += New-Problem "model-cpu:$name" "Ollama model $name is on CPU (size_vram is 0)."
            }
        }
    } catch {
        # The version probe answered, so Ollama is up; a failed /api/ps probe
        # adds no model problem on this run.
    }
    return $problems
}

function Get-WorkerProblems {
    if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
        return @(New-Problem "worker-unhealthy" "Worker is not healthy: docker CLI was not found.")
    }
    $result = $null
    Push-Location $repoRoot
    try {
        $result = Invoke-Native -FilePath "docker" -Arguments @("compose", "ps", "--format", "json", "worker")
    } finally {
        Pop-Location
    }
    if ($result.ExitCode -ne 0) {
        return @(New-Problem "worker-unhealthy" "Worker status could not be read: docker compose ps failed.")
    }
    $lines = @($result.Output | ForEach-Object { $_.ToString().Trim() } | Where-Object { $_ })
    if ($lines.Count -eq 0) {
        return @(New-Problem "worker-unhealthy" "Worker container was not found (the stack is not running).")
    }
    $entries = @()
    $joined = ($lines -join "`n").Trim()
    try {
        if ($joined.StartsWith("[")) {
            $entries = @($joined | ConvertFrom-Json)
        } else {
            foreach ($line in $lines) {
                $entries += ($line | ConvertFrom-Json)
            }
        }
    } catch {
        return @(New-Problem "worker-unhealthy" "Worker status could not be read: docker compose ps returned unexpected output.")
    }
    $worker = $null
    foreach ($entry in $entries) {
        $service = [string](Get-Prop $entry "Service")
        $name = [string](Get-Prop $entry "Name")
        if ($service -eq "worker" -or $name -match "sunday-worker") {
            $worker = $entry
            break
        }
    }
    if ($null -eq $worker) {
        return @(New-Problem "worker-unhealthy" "Worker container was not found (the stack is not running).")
    }
    $health = [string](Get-Prop $worker "Health")
    $state = [string](Get-Prop $worker "State")
    if ($health -and $health -ne "healthy") {
        return @(New-Problem "worker-unhealthy" "Worker container is $health.")
    }
    if ($state -and $state -ne "running") {
        return @(New-Problem "worker-unhealthy" "Worker container state is $state.")
    }
    if (-not $health -and -not $state) {
        return @(New-Problem "worker-unhealthy" "Worker container state could not be read.")
    }
    return @()
}

function Get-DiskProblems {
    try {
        $drive = Get-PSDrive -Name $Drive -PSProvider FileSystem -ErrorAction Stop
    } catch {
        return @(New-Problem "disk-check-error" "Drive ${Drive}: could not be read.")
    }
    if ($null -eq $drive.Free) {
        return @(New-Problem "disk-check-error" "Drive ${Drive}: free space could not be read.")
    }
    $freeGb = [math]::Round([double]$drive.Free / 1GB, 1)
    if ($freeGb -lt $MinDiskGB) {
        return @(New-Problem "disk-low" "Drive ${Drive}: has $freeGb GB free (below $MinDiskGB GB).")
    }
    return @()
}

function Send-NtfyAlert {
    param([string]$BaseUrl, [string]$Topic, [string]$Message)
    $uri = "$($BaseUrl.TrimEnd('/'))/$Topic"
    $headers = @{ Title = "Sunday watchdog"; Priority = "high"; Tags = "warning" }
    try {
        $null = Invoke-RestMethod -Method Post -Uri $uri -Headers $headers -Body $Message `
            -ContentType "text/plain; charset=utf-8" -TimeoutSec 15 -ErrorAction Stop
        return $true
    } catch {
        $status = $null
        try {
            if ($null -ne $_.Exception.Response -and $null -ne $_.Exception.Response.StatusCode) {
                $status = [int]$_.Exception.Response.StatusCode
            }
        } catch {
            $status = $null
        }
        if ($status) {
            [Console]::Error.WriteLine("Could not send ntfy alert: HTTP $status.")
        } else {
            [Console]::Error.WriteLine("Could not send ntfy alert: request failed.")
        }
        return $false
    }
}

$state = @{}
if (Test-Path -LiteralPath $StateFile) {
    try {
        $rawState = Get-Content -LiteralPath $StateFile -Raw -Encoding UTF8 -ErrorAction Stop
        if (-not [string]::IsNullOrWhiteSpace($rawState)) {
            $parsed = $rawState | ConvertFrom-Json -ErrorAction Stop
            foreach ($prop in $parsed.PSObject.Properties) {
                $state[$prop.Name] = [string]$prop.Value
            }
        }
    } catch {
        $state = @{}
    }
}

$problems = @()
$problems += Get-GpuProblems
$problems += Get-OllamaProblems
$problems += Get-WorkerProblems
$problems += Get-DiskProblems

$now = [DateTimeOffset]::UtcNow
if ($problems.Count -eq 0) {
    Write-Output "gpu-watchdog: all checks OK."
    exit 0
}

Write-Output "gpu-watchdog: $($problems.Count) problem(s) found."
$sendFailed = $false
$stateChanged = $false

foreach ($problem in $problems) {
    $lastAlert = $null
    if ($state.ContainsKey($problem.Key)) {
        try {
            $lastAlert = [DateTimeOffset]::Parse($state[$problem.Key])
        } catch {
            $lastAlert = $null
        }
    }
    if ($null -ne $lastAlert -and ($now - $lastAlert).TotalHours -lt $CooldownHours) {
        Write-Output "Alert skipped (sent less than $CooldownHours h ago): $($problem.Message)"
        continue
    }
    if ($DryRun) {
        Write-Output "Dry run: would send alert: $($problem.Message)"
        $state[$problem.Key] = $now.ToString("o")
        continue
    }
    if (Send-NtfyAlert -BaseUrl $NtfyBaseUrl -Topic $topic -Message $problem.Message) {
        $state[$problem.Key] = $now.ToString("o")
        $stateChanged = $true
        Write-Output "Alert sent: $($problem.Message)"
    } else {
        $sendFailed = $true
    }
}

if ($stateChanged) {
    $staleBefore = $now.AddDays(-7)
    $staleKeys = @()
    foreach ($key in @($state.Keys)) {
        try {
            if ([DateTimeOffset]::Parse($state[$key]) -lt $staleBefore) {
                $staleKeys += $key
            }
        } catch {
            $staleKeys += $key
        }
    }
    foreach ($key in $staleKeys) { $state.Remove($key) }
    try {
        $stateParent = Split-Path -Parent $StateFile
        if ($stateParent -and -not (Test-Path -LiteralPath $stateParent)) {
            New-Item -ItemType Directory -Path $stateParent -Force | Out-Null
        }
        $state | ConvertTo-Json -Depth 3 | Set-Content -LiteralPath $StateFile -Encoding UTF8
    } catch {
        [Console]::Error.WriteLine("Could not save the watchdog state file.")
    }
}

if ($sendFailed) { exit 1 }
exit 0
