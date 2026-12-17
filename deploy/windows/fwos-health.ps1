# Health checks, portal restart and rollback, shared by update.ps1 and the
# self-healing watchdog (watchdog.ps1). Dot-source only; depends on nothing
# else, so the watchdog's protected copy in config\watchdog can use it.
#
# STANDING RULE (Kunal, 16 Dec 2026): nothing here restarts, shuts down or logs
# off Windows. Recovery restarts only the portal and Angel engine tasks.
#Requires -Version 7.0

$script:FwosTenantSlug = 'vj-desai-family'

function Get-FwosHealthPaths([string]$Root = 'F:\Family Office') {
    $release = Join-Path $Root 'releases\fwos-portal-last-good'
    [pscustomobject]@{
        Root          = $Root
        App           = Join-Path $Root 'app'
        ServerDir     = Join-Path $Root 'app\.next\standalone'
        NodeDir       = Join-Path $Root 'runtime\node'
        PgBin         = Join-Path $Root 'runtime\postgresql\bin'
        Secrets       = Join-Path $Root 'secrets'
        LogDir        = Join-Path $Root 'logs'
        ConfigFile    = Join-Path $Root 'config\fwos-settings.env'
        ReleaseDir    = $release
        ReleaseCommit = Join-Path $Root 'releases\fwos-portal-last-good-commit.txt'
        Installed     = Join-Path $Root 'config\auto-update\installed-commit.txt'
        FailedCommit  = Join-Path $Root 'config\auto-update\failed-commit.txt'
        UpdateLock    = Join-Path $Root 'config\auto-update\update-running.txt'
        WatchdogDir   = Join-Path $Root 'config\watchdog'
        StateFile     = Join-Path $Root 'config\watchdog\fwos-watchdog-state.json'
        StatusFile    = Join-Path $Root 'config\watchdog\fwos-watchdog-status.json'
        PauseFile     = Join-Path $Root 'config\watchdog\pause-until.txt'
        PortalTask    = 'Family Wealth OS Portal'
        EngineTask    = 'Family Wealth OS Angel Engine'
        UpdateTask    = 'Family Wealth OS Auto Update'
        PgService     = 'FamilyWealthOS-Postgres'
        Port          = 3000
    }
}

function New-Check([bool]$Ok, [string]$Detail, [bool]$DbProblem = $false) {
    [pscustomobject]@{ Ok = $Ok; Detail = $Detail; DbProblem = $DbProblem }
}

function Get-BodyText($Response) {
    if ($Response.Content -is [byte[]]) { return [Text.Encoding]::UTF8.GetString($Response.Content) }
    return [string]$Response.Content
}

function Read-FwosText([string]$Path) { if (Test-Path $Path) { (Get-Content $Path -Raw).Trim() } else { '' } }

function Get-FwosSetting($P, [string]$Key) {
    if (-not (Test-Path $P.ConfigFile)) { return '' }
    foreach ($line in Get-Content $P.ConfigFile) { if ($line -match "^\s*$Key=(.*)$") { return $Matches[1].Trim() } }
    return ''
}

function Get-FwosPublicHost($P) { ((Get-FwosSetting $P 'FWOS_PUBLIC_HOSTS') -split ',')[0].Trim() }

# Is the portal on 127.0.0.1 serving? Database reachable (/api/health), the
# sign-in page renders, and its script files load (a build without its static
# files shows a blank page). Returns Ok and a one-line reason.
function Test-PortalHealth($P, [int]$TimeoutSec = 15) {
    $secret  = Read-FwosText (Join-Path $P.Secrets 'proxy_secret')
    $headers = @{ 'x-fwos-proxy-secret' = $secret }
    $base    = "http://127.0.0.1:$($P.Port)"
    try {
        $h = Invoke-WebRequest -Uri "$base/api/health" -Headers $headers -TimeoutSec $TimeoutSec -SkipHttpErrorCheck
        if ($h.StatusCode -eq 404) {
            # A build from before /api/health existed: fall back to the tunnel ping.
            $h = Invoke-WebRequest -Uri "$base/api/ping" -Headers $headers -TimeoutSec $TimeoutSec -SkipHttpErrorCheck
            if ($h.StatusCode -ne 204) { return New-Check $false ("/api/ping answered HTTP $($h.StatusCode)") }
        } elseif ($h.StatusCode -ne 200) {
            return New-Check $false ("/api/health answered HTTP $($h.StatusCode): $(Get-BodyText $h)") ((Get-BodyText $h) -match '"database"\s*:\s*"down"')
        }
        $login = Invoke-WebRequest -Uri "$base/login" -Headers $headers -TimeoutSec $TimeoutSec -SkipHttpErrorCheck -MaximumRedirection 0
        if ($login.StatusCode -ne 200) { return New-Check $false ("/login answered HTTP $($login.StatusCode)") }
        if ((Get-BodyText $login) -match '"(/_next/static/[^"]+?\.(?:js|css))"') {
            $asset = Invoke-WebRequest -Uri "$base$($Matches[1])" -Headers $headers -TimeoutSec $TimeoutSec -SkipHttpErrorCheck
            if ($asset.StatusCode -ne 200) { return New-Check $false ("Script file $($Matches[1]) answered HTTP $($asset.StatusCode) (build incomplete)") }
        } else {
            return New-Check $false ('/login page has no script files (build incomplete)')
        }
        return New-Check $true ('Portal answers; database reachable; sign-in page loads.')
    } catch {
        return New-Check $false ("Portal not answering: $($_.Exception.Message)")
    }
}

# Can this PC reach the database directly (not through the portal)?
function Test-Database($P) {
    try {
        $url = (Read-FwosText (Join-Path $P.Secrets 'database_url')) -replace '\?.*$', ''
        $env:PGCONNECT_TIMEOUT = '5'
        $out = & (Join-Path $P.PgBin 'psql.exe') -X -q -t -A -d $url -c 'SELECT 1' 2>&1 | Out-String
        return ($LASTEXITCODE -eq 0 -and $out.Trim() -eq '1')
    } catch { return $false }
}

# Wait up to $Seconds for the portal to pass Test-PortalHealth.
function Wait-PortalHealthy($P, [int]$Seconds = 120) {
    $deadline = (Get-Date).AddSeconds($Seconds)
    $last = $null
    do {
        $last = Test-PortalHealth $P 10
        if ($last.Ok) { return $last }
        Start-Sleep -Seconds 5
    } while ((Get-Date) -lt $deadline)
    return $last
}

# The public path (Vercel -> Tailscale Funnel -> this PC). /api/ping holds no data.
function Test-PublicLink($P) {
    $publicHost = Get-FwosPublicHost $P
    if (-not $publicHost) { return New-Check $true ('No public site configured.') }
    try {
        $r = Invoke-WebRequest -Uri "https://$publicHost/api/ping" -TimeoutSec 20 -SkipHttpErrorCheck
        if ($r.StatusCode -eq 204) { return New-Check $true ("https://$publicHost answers.") }
        return New-Check $false ("https://$publicHost/api/ping answered HTTP $($r.StatusCode)")
    } catch {
        return New-Check $false ("https://$publicHost not reachable: $($_.Exception.Message)")
    }
}

# A build must accept sign-in from the public site: the 15 Dec outage was a
# build made without FWOS_PUBLIC_HOSTS, which rejected every sign-in.
function Test-PortalBuild($P) {
    $server = Join-Path $P.ServerDir 'server.js'
    if (-not (Test-Path $server)) { return New-Check $false ("$server is missing") }
    if (-not (Test-Path (Join-Path $P.ServerDir '.next\static'))) { return New-Check $false ('Static files were not copied into the build') }
    $publicHost = Get-FwosPublicHost $P
    $req = Join-Path $P.ServerDir '.next\required-server-files.json'
    if ($publicHost -and (Test-Path $req)) {
        $origins = @()
        try { $origins = @((Get-Content $req -Raw | ConvertFrom-Json -AsHashtable)['config']['experimental']['serverActions']['allowedOrigins']) } catch { }
        if ($origins -notcontains $publicHost) { return New-Check $false ("Build does not accept sign-in from $publicHost (built without FWOS_PUBLIC_HOSTS)") }
    }
    return New-Check $true ('Build complete.')
}

# Stop the portal task and its node process, then start it again. App only.
function Restart-PortalTask($P) {
    Stop-ScheduledTask -TaskName $P.PortalTask -ErrorAction SilentlyContinue
    Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" |
        Where-Object { $_.CommandLine -like '*server.js*' -and $_.ExecutablePath -like "$($P.NodeDir)*" } |
        ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
    Start-Sleep -Seconds 2
    Start-ScheduledTask -TaskName $P.PortalTask
}

function Invoke-Mirror([string]$From, [string]$To) {
    New-Item -ItemType Directory -Force -Path $To | Out-Null
    & robocopy $From $To /MIR /R:2 /W:2 /NFL /NDL /NJH /NJS /NP | Out-Null
    if ($LASTEXITCODE -ge 8) { throw "Copy $From -> $To failed (robocopy $LASTEXITCODE)." }
}

# Keep a copy of the running, healthy build so a broken update can be undone.
function Save-LastGoodPortal($P, [string]$Commit) {
    if (-not $Commit) { return $false }
    if ((Read-FwosText $P.ReleaseCommit) -eq $Commit -and (Test-Path (Join-Path $P.ReleaseDir 'server.js'))) { return $true }
    if (Test-Path $P.ReleaseCommit) { Remove-Item $P.ReleaseCommit -Force }   # half-copied = not good
    Invoke-Mirror $P.ServerDir $P.ReleaseDir
    Set-Content -Path $P.ReleaseCommit -Value $Commit -Encoding ascii
    return $true
}

function Test-LastGoodPortal($P) {
    (Read-FwosText $P.ReleaseCommit) -and (Test-Path (Join-Path $P.ReleaseDir 'server.js'))
}

# Put the last good build back and start the portal on it. The database keeps
# its newer schema (changes are additive); the Angel engine is not touched.
function Restore-LastGoodPortal($P) {
    if (-not (Test-LastGoodPortal $P)) { return New-Check $false ('No last good build kept yet.') }
    $commit = Read-FwosText $P.ReleaseCommit
    Stop-ScheduledTask -TaskName $P.PortalTask -ErrorAction SilentlyContinue
    Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" |
        Where-Object { $_.CommandLine -like '*server.js*' -and $_.ExecutablePath -like "$($P.NodeDir)*" } |
        ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
    Start-Sleep -Seconds 3
    Invoke-Mirror $P.ReleaseDir $P.ServerDir
    Start-ScheduledTask -TaskName $P.PortalTask
    $h = Wait-PortalHealthy $P 120
    return [pscustomobject]@{ Ok = $h.Ok; Commit = $commit; Detail = "Rolled back to $($commit.Substring(0, [Math]::Min(7, $commit.Length))): $($h.Detail)" }
}

# ---- Status for the portal (Admin Settings > Portal health) ----------------

function ConvertTo-SqlText([string]$Text) {
    if ($null -eq $Text) { return 'NULL' }
    $t = $Text -replace "[`r`n]+", ' '
    if ($t.Length -gt 900) { $t = $t.Substring(0, 900) }
    "'" + ($t -replace "'", "''") + "'"
}

# One psql call: upsert each component's status and append events. Best
# effort: when the database itself is down, the status file and log still hold it.
function Send-FwosHealth($P, [object[]]$Rows, [object[]]$Events = @()) {
    try {
        $url = (Read-FwosText (Join-Path $P.Secrets 'database_url')) -replace '\?.*$', ''
        if (-not $url) { return 'No database_url secret.' }
        $slug = ConvertTo-SqlText $script:FwosTenantSlug
        $sql = [Text.StringBuilder]::new()
        foreach ($r in $Rows) {
            [void]$sql.AppendLine(@"
INSERT INTO "ServiceHealth" ("id","tenantId","component","status","detail","checkedAt","changedAt")
SELECT gen_random_uuid()::text, t."id", $(ConvertTo-SqlText $r.Component), $(ConvertTo-SqlText $r.Status), $(ConvertTo-SqlText $r.Detail), (now() AT TIME ZONE 'UTC'), (now() AT TIME ZONE 'UTC') FROM "Tenant" t WHERE t."slug" = $slug
ON CONFLICT ("tenantId","component") DO UPDATE SET "status" = EXCLUDED."status", "detail" = EXCLUDED."detail", "checkedAt" = (now() AT TIME ZONE 'UTC'),
  "changedAt" = CASE WHEN "ServiceHealth"."status" = EXCLUDED."status" THEN "ServiceHealth"."changedAt" ELSE (now() AT TIME ZONE 'UTC') END;
"@)
        }
        foreach ($e in $Events) {
            [void]$sql.AppendLine(@"
INSERT INTO "ServiceHealthEvent" ("id","tenantId","component","action","detail","commit","createdAt")
SELECT gen_random_uuid()::text, t."id", $(ConvertTo-SqlText $e.Component), $(ConvertTo-SqlText $e.Action), $(ConvertTo-SqlText $e.Detail), $(ConvertTo-SqlText $e.Commit), (now() AT TIME ZONE 'UTC') FROM "Tenant" t WHERE t."slug" = $slug;
"@)
        }
        $env:PGCONNECT_TIMEOUT = '5'
        $out = $sql.ToString() | & (Join-Path $P.PgBin 'psql.exe') -X -q -v ON_ERROR_STOP=1 -d $url 2>&1 | Out-String
        if ($LASTEXITCODE -ne 0) { return "Status not saved to the database: $($out.Trim())" }
        return ''
    } catch { return "Status not saved to the database: $($_.Exception.Message)" }
}
