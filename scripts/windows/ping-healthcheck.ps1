#requires -Version 5.1
<#
.SYNOPSIS
Send one HTTPS ping to the external healthcheck URL in .env.

.DESCRIPTION
Reads HEALTHCHECK_PING_URL from apps/worker/.env (or the root .env if the
worker file is absent) and sends a single GET request. The URL is treated as
a secret: it is never printed. Exit code 0 means the ping returned 2xx.
#>
[CmdletBinding()]
param(
    [string]$EnvFile
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$repoRoot = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
if ([string]::IsNullOrWhiteSpace($EnvFile)) {
    $workerEnv = Join-Path $repoRoot "apps\worker\.env"
    $rootEnv = Join-Path $repoRoot ".env"
    if (Test-Path -LiteralPath $workerEnv) {
        $EnvFile = $workerEnv
    } elseif (Test-Path -LiteralPath $rootEnv) {
        $EnvFile = $rootEnv
    } else {
        $EnvFile = $workerEnv
    }
}

if (-not (Test-Path -LiteralPath $EnvFile)) {
    throw "Env file not found: $EnvFile. Add HEALTHCHECK_PING_URL to apps/worker/.env."
}

$url = $null
foreach ($rawLine in Get-Content -LiteralPath $EnvFile -Encoding UTF8) {
    $line = $rawLine.Trim()
    if (-not $line -or $line.StartsWith("#")) { continue }
    if ($line -match '^(?:export\s+)?HEALTHCHECK_PING_URL\s*=\s*(.*)$') {
        $value = $Matches[1].Trim()
        if ($value.Length -ge 2 -and (
                ($value.StartsWith('"') -and $value.EndsWith('"')) -or
                ($value.StartsWith("'") -and $value.EndsWith("'"))
            )) {
            $value = $value.Substring(1, $value.Length - 2)
        }
        $url = $value.Trim()
    }
}

if ([string]::IsNullOrWhiteSpace($url)) {
    throw "HEALTHCHECK_PING_URL is missing or empty in $EnvFile."
}

$uri = $null
if (-not [System.Uri]::TryCreate($url, [System.UriKind]::Absolute, [ref]$uri) -or $uri.Scheme -ne "https") {
    throw "HEALTHCHECK_PING_URL in $EnvFile must be an https URL."
}

try {
    $response = Invoke-WebRequest -Uri $uri.AbsoluteUri -Method Get -TimeoutSec 15 -UseBasicParsing -ErrorAction Stop
    if ($response.StatusCode -lt 200 -or $response.StatusCode -ge 300) {
        [Console]::Error.WriteLine("Healthcheck ping failed: HTTP $($response.StatusCode).")
        exit 1
    }
    Write-Output "Healthcheck ping OK (HTTP $($response.StatusCode))."
    exit 0
} catch {
    $status = $null
    if ($null -ne $_.Exception.Response -and $null -ne $_.Exception.Response.StatusCode) {
        $status = [int]$_.Exception.Response.StatusCode
    }
    if ($status) {
        [Console]::Error.WriteLine("Healthcheck ping failed: HTTP $status.")
    } else {
        [Console]::Error.WriteLine("Healthcheck ping failed: the request did not succeed.")
    }
    exit 1
}
