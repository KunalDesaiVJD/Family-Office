<#
.SYNOPSIS
  Pull the latest code, rebuild the portal, apply new database changes and
  restart ONLY the portal and the Angel engine. Never restarts Windows:
  a pending Windows restart is only logged (Kunal's standing rule, 16 Dec 2026).

.DESCRIPTION
  Run by hand from an elevated PowerShell 7, or unattended by the
  "Family Wealth OS Auto Update" task (SYSTEM, see auto-update.ps1).
  The portal and engine are always started again, even when a step fails,
  so a failed update never leaves the portal down. Each run also refreshes
  the auto-update task, so changes to it arrive with a normal git pull.
#>
. "$PSScriptRoot\common.ps1"
Assert-Admin

$failed = $null
try {
    Write-Step 'Getting the latest code'
    Invoke-InApp 'git' @('pull', '--ff-only')

    Write-Step 'Stopping the portal and the Angel engine'
    Stop-Portal; Stop-Engine

    Write-Step 'Rebuilding and applying database changes'
    Build-Portal
    Save-InstalledCommit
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
    if (Start-FwosTasks) { Write-Ok 'Portal answers.' } else { Write-Warn2 'Portal did not answer within a minute.' }
    & "$PSScriptRoot\check.ps1"
    if (Test-PendingReboot) { Write-Warn2 (Get-RebootSkippedNote) }
}
if ($failed) { exit 1 }
