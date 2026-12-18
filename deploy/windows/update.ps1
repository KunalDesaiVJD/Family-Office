<#
.SYNOPSIS
  Pull the latest code, rebuild the portal, apply new database changes and
  restart ONLY the portal and the Angel engine. Never restarts Windows:
  a pending Windows restart is only logged (Kunal's standing rule, 16 Dec 2026).

.DESCRIPTION
  Run by hand from an elevated PowerShell 7, or unattended by the
  "Family Wealth OS Auto Update" task (SYSTEM, see auto-update.ps1).
  The running build is kept as the last good build first. The new build is
  switched to only when it passes the health check (database, sign-in page,
  script files); otherwise the last good build is put back. The portal and
  engine are always started again, so a failed update never leaves the portal
  down. While it runs, the self-healing watchdog (watchdog.ps1) stands aside. Each run also refreshes
  the auto-update task, so changes to it arrive with a normal git pull.
#>
. "$PSScriptRoot\common.ps1"
Assert-Admin

# Tell the watchdog an update is replacing the build (it waits until this is gone).
$H = Get-FwosHealthPaths $Root
New-Item -ItemType Directory -Force -Path $AutoUpdateDir | Out-Null
Set-Content -Path $H.UpdateLock -Value (Get-Date -Format 'o') -Encoding ascii

$failed = $null
$built = $false
try {
    Write-Step 'Keeping the running build as the last good build'
    # Only a build that passes the health check is kept, so a rollback always lands on a working portal.
    $running = Read-FwosText $InstalledFile
    if ($running -and (Test-PortalHealth $H).Ok) {
        try { [void](Save-LastGoodPortal $H $running); Write-Ok "Kept build $($running.Substring(0,7)) in $($H.ReleaseDir)." }
        catch { Write-Warn2 "Could not keep the running build: $($_.Exception.Message)" }
    } elseif (Test-LastGoodPortal $H) { Write-Ok "Running build not healthy; keeping the earlier good build $((Read-FwosText $H.ReleaseCommit).Substring(0,7))." }
    else { Write-Warn2 'No healthy build to keep yet; a failed update cannot be rolled back this time.' }

    Write-Step 'Getting the latest code'
    Invoke-InApp 'git' @('pull', '--ff-only')

    # The portal keeps serving the current build while packages install; only
    # the engine (which runs from app\node_modules) stops. A stalled install
    # therefore no longer takes the portal down (18 Dec 2026 outage).
    Write-Step 'Stopping the Angel engine and installing packages'
    Stop-Engine
    Install-AppPackages

    Write-Step 'Stopping the portal, rebuilding and applying database changes'
    Stop-Portal
    Build-Portal
    $check = Test-PortalBuild $H
    if (-not $check.Ok) { throw "New build is not usable: $($check.Detail)" }
    $built = $true
} catch {
    $failed = $_.Exception.Message
    Write-Warn2 "Update step failed: $failed"
} finally {
    Write-Step 'Starting the portal and the Angel engine'
    Register-BootTask $PortalTask 'run-portal.ps1'
    Register-BootTask $EngineTask 'run-engine.ps1'
    Register-BackupTask
    try { Set-NoAutoRestartPolicy | ForEach-Object { Write-Host "  $_" } } catch { Write-Warn2 "No-restart policy not applied: $($_.Exception.Message)" }
    try { Register-AutoUpdateTask } catch { Write-Warn2 "Auto-update task not refreshed: $($_.Exception.Message)" }
    try { Register-WatchdogTask } catch { Write-Warn2 "Watchdog task not refreshed: $($_.Exception.Message)" }
    [void](Start-FwosTasks)

    # Switch to the new build only if it passes the health check; otherwise
    # put the last good build back so the portal stays up.
    $newCommit = (& git -C $AppDir rev-parse HEAD).Trim()
    $health = Wait-PortalHealthy $H 180
    $events = @()
    if ($built -and $health.Ok) {
        Save-InstalledCommit
        try { [void](Save-LastGoodPortal $H $newCommit) } catch { Write-Warn2 "Could not keep the new build: $($_.Exception.Message)" }
        Write-Ok "New build $($newCommit.Substring(0,7)) is healthy: $($health.Detail)"
        $events += [pscustomobject]@{ Component = 'UPDATE'; Action = 'UPDATE_OK'; Detail = "Installed $($newCommit.Substring(0,7))."; Commit = $newCommit }
    } else {
        if (-not $failed) { $failed = "New build $($newCommit.Substring(0,7)) failed the health check: $($health.Detail)" }
        Write-Warn2 $failed
        $events += [pscustomobject]@{ Component = 'UPDATE'; Action = 'UPDATE_FAILED'; Detail = $failed; Commit = $newCommit }
        if (-not $health.Ok -and (Test-LastGoodPortal $H)) {
            Write-Step 'Rolling back to the last good build'
            $r = Restore-LastGoodPortal $H
            if ($r.Ok) {
                Write-Ok $r.Detail
                Set-Content -Path $InstalledFile -Value $r.Commit -Encoding ascii
            } else { Write-Warn2 $r.Detail }
            $events += [pscustomobject]@{ Component = 'PORTAL'; Action = ($(if ($r.Ok) { 'ROLLBACK' } else { 'ROLLBACK_FAILED' })); Detail = $r.Detail; Commit = $newCommit }
        }
        New-Item -ItemType Directory -Force -Path $AutoUpdateDir | Out-Null
        Set-Content -Path $FailedFile -Value $newCommit -Encoding ascii
    }
    $note = Send-FwosHealth $H @([pscustomobject]@{ Component = 'UPDATE'; Status = ($(if ($failed) { 'ATTENTION' } else { 'OK' })); Detail = ($(if ($failed) { $failed } else { "Installed $($newCommit.Substring(0,7))." })) }) $events
    if ($note) { Write-Warn2 $note }
    Remove-Item $H.UpdateLock -Force -ErrorAction SilentlyContinue
    & "$PSScriptRoot\check.ps1"
    if (Test-PendingReboot) { Write-Warn2 (Get-RebootSkippedNote) }
}
if ($failed) { exit 1 }
