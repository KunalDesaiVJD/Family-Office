<#
.SYNOPSIS
  Self-healing watchdog for Family Wealth OS. Runs every minute as SYSTEM
  (task "Family Wealth OS Watchdog"), so a broken portal is fixed on the PC
  itself without anyone opening a session or touching the desk.

.DESCRIPTION
  Each run:
  - Skips while an update is running (update.ps1 holds config\auto-update\update-running.txt)
    or while config\watchdog\pause-until.txt holds a future time (yyyy-MM-dd HH:mm, IST).
  - Starts PostgreSQL and the Angel engine task if they have stopped (a running
    engine is never restarted).
  - Checks the portal on 127.0.0.1:3000 (database, sign-in page, script files).
    After 2 failed checks in a row it restarts the portal task. If the portal is
    still failing after 2 restarts within the hour and a last good build is kept
    (releases\fwos-portal-last-good), it rolls back to that build.
  - Checks the public site (Vercel -> Tailscale Funnel -> this PC). After 3 failed
    checks in a row it starts the Tailscale service and turns the Funnel on if off.
  - Writes each component's status (and every restart or rollback) to the
    database for Admin Settings > Portal health, to
    config\watchdog\fwos-watchdog-status.json, and actions to
    logs\fwos-watchdog-yyyymmdd.log.
  Never restarts, shuts down or logs off Windows (Kunal's standing rule, 16 Dec 2026).
  Runs from a protected copy in config\watchdog (update.ps1 refreshes it).
#>
#Requires -Version 7.0
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'fwos-health.ps1')
$P = Get-FwosHealthPaths 'F:\Family Office'
New-Item -ItemType Directory -Force -Path $P.LogDir, $P.WatchdogDir | Out-Null
$log = Join-Path $P.LogDir ("fwos-watchdog-{0}.log" -f (Get-Date -Format 'yyyyMMdd'))
function Write-Log([string]$Text) { Add-Content -Path $log -Value ("{0} {1}" -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $Text) }

$now    = Get-Date
$rows   = [Collections.Generic.List[object]]::new()
$events = [Collections.Generic.List[object]]::new()
function Set-Row([string]$Component, [string]$Status, [string]$Detail) { $rows.Add([pscustomobject]@{ Component = $Component; Status = $Status; Detail = $Detail }) }
function Add-Event([string]$Component, [string]$Action, [string]$Detail, [string]$Commit = $null) {
    $events.Add([pscustomobject]@{ Component = $Component; Action = $Action; Detail = $Detail; Commit = $Commit })
    Write-Log "$Component ${Action}: $Detail"
}

# State kept between runs (failure counts, recent restarts).
$state = [pscustomobject]@{ portalFails = 0; publicFails = 0; restarts = @(); lastActionAt = $null; rolledBackFrom = ''; lastStatus = @{} }
if (Test-Path $P.StateFile) {
    try { $s = Get-Content $P.StateFile -Raw | ConvertFrom-Json -AsHashtable; foreach ($k in @($s.Keys)) { $state.$k = $s[$k] } } catch { }
}
if ($null -eq $state.lastStatus) { $state.lastStatus = @{} }
$state.restarts = @(@($state.restarts) | Where-Object { $_ -and ([datetime]$_) -gt $now.AddHours(-1) })

try {
    # Paused by an operator, or an update is replacing the build right now.
    $pause = Read-FwosText $P.PauseFile
    if ($pause -and ([datetime]$pause) -gt $now) { exit 0 }
    if (Test-Path $P.UpdateLock) {
        if ((Get-Item $P.UpdateLock).LastWriteTime -gt $now.AddHours(-2)) {
            Set-Row 'UPDATE' 'RUNNING' "Update in progress since $((Get-Item $P.UpdateLock).LastWriteTime.ToString('HH:mm'))."
            exit 0   # the finally block saves the status
        }
        Write-Log 'Removed a stale update lock (older than 2 hours).'
        Remove-Item $P.UpdateLock -Force
    }

    # 1. Database service.
    $pg = Get-Service $P.PgService -ErrorAction SilentlyContinue
    if (-not $pg) { Set-Row 'DATABASE' 'ATTENTION' "Service $($P.PgService) is not installed." }
    elseif ($pg.Status -ne 'Running') {
        try { Start-Service $P.PgService; Add-Event 'DATABASE' 'START' "PostgreSQL was $($pg.Status); started it." }
        catch { Add-Event 'DATABASE' 'START_FAILED' $_.Exception.Message }
        Set-Row 'DATABASE' 'RECOVERING' "PostgreSQL was $($pg.Status)."
    } else { Set-Row 'DATABASE' 'OK' 'PostgreSQL is running.' }

    # 2. Portal.
    $installed = Read-FwosText $P.Installed
    $health = Test-PortalHealth $P
    if ($health.Ok) {
        if ($state.portalFails -gt 0) { Add-Event 'PORTAL' 'RECOVERED' $health.Detail $installed }
        $state.portalFails = 0
        Set-Row 'PORTAL' 'OK' $health.Detail
        # First healthy run on a new build: keep it as the last good build.
        if ($installed -and (Read-FwosText $P.ReleaseCommit) -ne $installed -and $state.rolledBackFrom -ne $installed) {
            try { if (Save-LastGoodPortal $P $installed) { Add-Event 'PORTAL' 'SAVED_GOOD_BUILD' "Kept build $($installed.Substring(0,7)) for rollback." $installed } }
            catch { Write-Log "Could not keep the last good build: $($_.Exception.Message)" }
        }
    } else {
        $state.portalFails++
        $recent  = @($state.restarts).Count
        $cooling = $state.lastActionAt -and ([datetime]$state.lastActionAt) -gt $now.AddMinutes(-3)
        $giveUp  = $recent -ge 6 -and $state.lastActionAt -and ([datetime]$state.lastActionAt) -gt $now.AddMinutes(-15)
        # The portal says the database is down and the database really is down:
        # restarting or rolling back the portal would not help (step 1 starts PostgreSQL).
        $dbDown  = $health.DbProblem -and -not (Test-Database $P)
        if ($state.portalFails -lt 2 -or $cooling -or $giveUp -or $dbDown) {
            $why = if ($dbDown) { "Waiting for the database. $($health.Detail)" } else { $health.Detail }
            Set-Row 'PORTAL' ($(if ($giveUp) { 'ATTENTION' } else { 'DOWN' })) $why
        } else {
            # Restart first; roll back only when 2 restarts within the hour did not
            # help, and never twice for the same build.
            $canRollBack = $recent -ge 2 -and -not $health.DbProblem -and (Test-LastGoodPortal $P) -and $state.rolledBackFrom -ne $installed
            $state.lastActionAt = $now.ToString('o')
            $state.restarts = @($state.restarts) + $now.ToString('o')
            if ($canRollBack) {
                $r = Restore-LastGoodPortal $P
                $state.rolledBackFrom = $installed
                Add-Event 'PORTAL' ($(if ($r.Ok) { 'ROLLBACK' } else { 'ROLLBACK_FAILED' })) "Portal failing after $recent restarts ($($health.Detail)). $($r.Detail)" $installed
                Set-Row 'PORTAL' ($(if ($r.Ok) { 'OK' } else { 'ATTENTION' })) $r.Detail
                if ($r.Ok -and $r.Commit -ne $installed) {
                    # The running build is the older one now. The updater will not
                    # retry the broken commit; it installs the next newer one.
                    Set-Content -Path $P.Installed -Value $r.Commit -Encoding ascii
                    if ($installed) { Set-Content -Path $P.FailedCommit -Value $installed -Encoding ascii }
                    $state.rolledBackFrom = $r.Commit
                }
                if ($r.Ok) { $state.portalFails = 0 }
            } else {
                Add-Event 'PORTAL' 'RESTART' "Portal failed $($state.portalFails) checks in a row: $($health.Detail)" $installed
                Restart-PortalTask $P
                $after = Wait-PortalHealthy $P 120
                Set-Row 'PORTAL' ($(if ($after.Ok) { 'OK' } else { 'RECOVERING' })) $after.Detail
                if ($after.Ok) { Add-Event 'PORTAL' 'RECOVERED' $after.Detail $installed; $state.portalFails = 0 }
            }
        }
    }

    # 3. Angel engine: start it if stopped; never restart a running engine.
    $engine = Get-ScheduledTask -TaskName $P.EngineTask -ErrorAction SilentlyContinue
    if (-not $engine) { Set-Row 'ENGINE' 'ATTENTION' 'Engine task is not registered.' }
    elseif ($engine.State -ne 'Running') {
        Start-ScheduledTask -TaskName $P.EngineTask
        Add-Event 'ENGINE' 'START' "Angel engine task was $($engine.State); started it."
        Set-Row 'ENGINE' 'RECOVERING' "Angel engine was $($engine.State); started it."
    } else { Set-Row 'ENGINE' 'OK' 'Angel engine is running.' }

    # 4. Public site, checked only while the portal itself is healthy.
    if ($health.Ok) {
        $pub = Test-PublicLink $P
        if ($pub.Ok) {
            if ($state.publicFails -ge 3) { Add-Event 'PUBLIC_LINK' 'RECOVERED' $pub.Detail }
            $state.publicFails = 0
            Set-Row 'PUBLIC_LINK' 'OK' $pub.Detail
        } else {
            $state.publicFails++
            Set-Row 'PUBLIC_LINK' 'DOWN' $pub.Detail
            if ($state.publicFails -eq 3 -or ($state.publicFails -gt 3 -and $state.publicFails % 15 -eq 0)) {
                $ts = Get-Service 'Tailscale' -ErrorAction SilentlyContinue
                if ($ts -and $ts.Status -ne 'Running') {
                    try { Start-Service 'Tailscale'; Add-Event 'PUBLIC_LINK' 'START' 'Tailscale service was stopped; started it.' }
                    catch { Add-Event 'PUBLIC_LINK' 'START_FAILED' "Tailscale: $($_.Exception.Message)" }
                }
                $tailscale = Get-Command tailscale -ErrorAction SilentlyContinue
                if (-not $tailscale) { $tailscale = Get-Item (Join-Path $env:ProgramFiles 'Tailscale\tailscale.exe') -ErrorAction SilentlyContinue }
                if ($tailscale) {
                    $funnel = & $tailscale.Source funnel status 2>&1 | Out-String
                    if ($funnel -notmatch 'https://\S+') {
                        & $tailscale.Source funnel --bg "$($P.Port)" 2>&1 | Out-Null
                        Add-Event 'PUBLIC_LINK' 'FUNNEL_ON' "Funnel was off; turned it on for port $($P.Port)."
                    } else { Add-Event 'PUBLIC_LINK' 'CHECKED' "Funnel is on but the public site fails: $($pub.Detail)" }
                }
            }
        }
    }
} catch {
    Write-Log "Watchdog error: $($_.Exception.Message)"
    Set-Row 'WATCHDOG' 'ATTENTION' $_.Exception.Message
} finally {
    if (-not ($rows | Where-Object Component -eq 'WATCHDOG')) { Set-Row 'WATCHDOG' 'OK' 'Watchdog ran.' }
    # Log status changes only, so the log stays short.
    foreach ($r in $rows) {
        if ($state.lastStatus[$r.Component] -ne $r.Status) { Write-Log "$($r.Component) is $($r.Status): $($r.Detail)" }
        $state.lastStatus[$r.Component] = $r.Status
    }
    $dbNote = Send-FwosHealth $P $rows $events
    if ($dbNote -and $state.lastStatus['STATUS_SAVE'] -ne 'FAILED') { Write-Log $dbNote }
    $state.lastStatus['STATUS_SAVE'] = $(if ($dbNote) { 'FAILED' } else { 'OK' })
    try {
        $state | ConvertTo-Json -Depth 5 | Set-Content -Path $P.StateFile -Encoding utf8
        [pscustomobject]@{ checkedAt = $now.ToString('o'); components = $rows; events = $events } |
            ConvertTo-Json -Depth 5 | Set-Content -Path $P.StatusFile -Encoding utf8
    } catch { }
}
exit 0
