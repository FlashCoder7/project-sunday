# Shared helpers for deploy.ps1 and smoke-chat.ps1. Values read from .env are
# never printed.
function Read-SundayEnv([string]$Path) {
    $vals = @{}
    foreach ($line in Get-Content -LiteralPath $Path -Encoding UTF8) {
        $t = $line.Trim()
        if (-not $t -or $t.StartsWith("#")) { continue }
        if ($t -match '^(?:export\s+)?([A-Z0-9_]+)\s*=\s*(.*)$') {
            $v = ($Matches[2] -replace '\s+#.*$', '').Trim().Trim('"').Trim("'")
            $vals[$Matches[1]] = $v
        }
    }
    foreach ($k in "SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY") {
        if (-not $vals[$k]) { throw "$k is missing in $Path." }
    }
    $vals
}

function Invoke-SundayRest($Env, [string]$Method, [string]$PathAndQuery, $Body = $null) {
    $h = @{ apikey = $Env.SUPABASE_SERVICE_ROLE_KEY; Authorization = "Bearer $($Env.SUPABASE_SERVICE_ROLE_KEY)"; Prefer = "return=representation" }
    $p = @{ Method = $Method; Uri = "$($Env.SUPABASE_URL.TrimEnd('/'))/rest/v1/$PathAndQuery"; Headers = $h; TimeoutSec = 20; UserAgent = "sunday-deploy" }
    # PowerShell's default Mozilla User-Agent made Supabase refuse the secret key ("Forbidden use of secret API key in browser").
    if ($null -ne $Body) { $p.Body = ($Body | ConvertTo-Json -Compress); $p.ContentType = "application/json" }
    Invoke-RestMethod @p
}

# Same pattern as start-hub.ps1: a native tool writing to stderr must not throw.
function Invoke-Native([string]$FilePath, [string[]]$Arguments = @()) {
    $previous = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    try { $out = & $FilePath @Arguments 2>&1; $code = $LASTEXITCODE } finally { $ErrorActionPreference = $previous }
    [pscustomobject]@{ ExitCode = $code; Output = @($out | ForEach-Object { $_.ToString() }) }
}
