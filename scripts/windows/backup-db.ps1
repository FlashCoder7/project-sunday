#requires -Version 5.1
<#
.SYNOPSIS
Back up the local Project Sunday Postgres database with pg_dump.

.DESCRIPTION
Writes a plain SQL dump named sunday-YYYYMMDD-HHmmss.sql into BackupDir.
Only files matching sunday-*.sql older than KeepDays are removed.
The password is never stored in this file: set it in the PGPASSWORD
environment variable before you run the script.

Defaults match supabase/config.toml (local port 58322, database postgres).
Use PG* environment variables or parameters to override them.
#>
[CmdletBinding()]
param(
    [string]$BackupDir = $env:SUNDAY_BACKUP_DIR,
    [string]$DbHost = $env:PGHOST,
    [int]$Port = 0,
    [string]$User = $env:PGUSER,
    [string]$Database = $env:PGDATABASE,
    [int]$KeepDays = 14,
    [string]$PgDump = "pg_dump"
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

if ([string]::IsNullOrWhiteSpace($BackupDir)) {
    throw "Set -BackupDir or the SUNDAY_BACKUP_DIR environment variable to the backup folder."
}
if ([string]::IsNullOrWhiteSpace($env:PGPASSWORD)) {
    throw "Set the PGPASSWORD environment variable before running this script. Never put the password in this file."
}
if ($KeepDays -lt 1) {
    throw "KeepDays must be 1 or more."
}
if ([string]::IsNullOrWhiteSpace($DbHost)) { $DbHost = "127.0.0.1" }
if ($Port -le 0) {
    if ($env:PGPORT) { $Port = [int]$env:PGPORT } else { $Port = 58322 }
}
if ([string]::IsNullOrWhiteSpace($User)) {
    if ($env:PGUSER) { $User = $env:PGUSER } else { $User = "postgres" }
}
if ([string]::IsNullOrWhiteSpace($Database)) {
    if ($env:PGDATABASE) { $Database = $env:PGDATABASE } else { $Database = "postgres" }
}

if (-not (Get-Command $PgDump -ErrorAction SilentlyContinue)) {
    throw "pg_dump was not found. Install the PostgreSQL client tools, or pass -PgDump with the full path to pg_dump.exe."
}

if (-not (Test-Path -LiteralPath $BackupDir)) {
    New-Item -ItemType Directory -Path $BackupDir -Force | Out-Null
}

$outFile = Join-Path $BackupDir ("sunday-{0}.sql" -f (Get-Date -Format "yyyyMMdd-HHmmss"))

$previous = $ErrorActionPreference
$ErrorActionPreference = "Continue"
try {
    & $PgDump `
        --host $DbHost `
        --port $Port `
        --username $User `
        --dbname $Database `
        --no-password `
        --format=plain `
        --no-owner `
        --no-privileges `
        --file $outFile
    $dumpExit = $LASTEXITCODE
} catch {
    [Console]::Error.WriteLine("pg_dump could not run: $($_.Exception.Message)")
    $dumpExit = 1
} finally {
    $ErrorActionPreference = $previous
}

if ($dumpExit -ne 0) {
    if (Test-Path -LiteralPath $outFile) {
        Remove-Item -LiteralPath $outFile -Force -ErrorAction SilentlyContinue
    }
    [Console]::Error.WriteLine("pg_dump failed with exit code $dumpExit. No backup was kept.")
    exit $dumpExit
}

$cutoff = (Get-Date).AddDays(-$KeepDays)
Get-ChildItem -LiteralPath $BackupDir -Filter "sunday-*.sql" -File -ErrorAction SilentlyContinue |
    Where-Object { $_.LastWriteTime -lt $cutoff } |
    ForEach-Object {
        Remove-Item -LiteralPath $_.FullName -Force
        Write-Output "Removed old backup $($_.Name)"
    }

Write-Output "Backup written: $outFile"
exit 0
