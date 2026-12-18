<#
.SYNOPSIS
  Unattended Family Wealth OS update, run every 5 minutes as SYSTEM by the
  "Family Wealth OS Auto Update" task (approved by Kunal, 15 Dec 2026).

.DESCRIPTION
  - Never runs on weekdays between 08:45 and 16:00 IST (market hours).
  - Starts the portal or engine again if either has stopped.
  - Installs only when GitHub has a commit newer than the running build:
    pulls, backs up the database, then runs update.ps1, which restarts only
    the portal and Angel engine. Never restarts or shuts down Windows, even
    when a restart is pending: it only logs that (Kunal's standing rule,
    16 Dec 2026: the PC restarts only with his written approval).
  - A commit whose update failed is not retried until a newer one arrives.
  Runs from a protected copy in config\auto-update (update.ps1 refreshes it).
  Log: F:\Family Office\logs\fwos-auto-update-yyyyMMdd.log
#>
#Requires -Version 7.0
$ErrorActionPreference = 'Stop'
$root      = 'F:\Family Office'
$app       = Join-Path $root 'app'
$scripts   = Join-Path $app 'deploy\windows'
$stateDir  = Join-Path $root 'config\auto-update'
$installed = Join-Path $stateDir 'installed-commit.txt'
$failedRef = Join-Path $stateDir 'failed-commit.txt'
$pwsh      = Join-Path $env:ProgramFiles 'PowerShell\7\pwsh.exe'
New-Item -ItemType Directory -Force -Path (Join-Path $root 'logs') | Out-Null
$log       = Join-Path $root ("logs\fwos-auto-update-{0}.log" -f (Get-Date -Format 'yyyyMMdd'))
function Write-Log([string]$Text) { Add-Content -Path $log -Value ("{0} {1}" -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $Text) }
function Read-Ref([string]$Path) { if (Test-Path $Path) { (Get-Content $Path -Raw).Trim() } else { '' } }
# Same check as common.ps1 (this copy runs on its own from config\auto-update).
function Test-PendingReboot {
    foreach ($k in 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Component Based Servicing\RebootPending',
                   'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\WindowsUpdate\Auto Update\RebootRequired') {
        if (Test-Path $k) { return $true }
    }
    $sm = Get-ItemProperty 'HKLM:\SYSTEM\CurrentControlSet\Control\Session Manager' -Name PendingFileRenameOperations -ErrorAction SilentlyContinue
    return [bool]($sm -and $sm.PendingFileRenameOperations)
}

try {
    $ist  = [TimeZoneInfo]::ConvertTimeBySystemTimeZoneId([DateTime]::UtcNow, 'India Standard Time')
    $mins = $ist.Hour * 60 + $ist.Minute

    # Keep the app running: start a stopped portal or engine task. This runs
    # at all hours, market hours included (18 Dec 2026: the portal stayed down
    # all morning because this check sat after the market-hours exit).
    # A leftover update lock older than 2 hours belongs to a run that was killed.
    $lock = Join-Path $stateDir 'update-running.txt'
    if ((Test-Path $lock) -and (Get-Item $lock).LastWriteTime -lt (Get-Date).AddHours(-2)) {
        Remove-Item $lock -Force; Write-Log 'Removed a stale update lock (older than 2 hours).'
    }
    if (-not (Test-Path $lock)) {
        foreach ($task in 'Family Wealth OS Portal', 'Family Wealth OS Angel Engine') {
            $t = Get-ScheduledTask -TaskName $task -ErrorAction SilentlyContinue
            if ($t -and $t.State -ne 'Running') { Start-ScheduledTask -TaskName $task; Write-Log "Started $task (it was $($t.State))." }
        }
    }

    if ($ist.DayOfWeek -notin @('Saturday', 'Sunday') -and $mins -ge 525 -and $mins -lt 960) { exit 0 }

    # SYSTEM does not own the checkout; trust it for this run only.
    $env:GIT_CONFIG_COUNT   = '1'
    $env:GIT_CONFIG_KEY_0   = 'safe.directory'
    $env:GIT_CONFIG_VALUE_0 = 'F:/Family Office/app'

    $branch = (& git -C $app rev-parse --abbrev-ref HEAD).Trim()
    & git -C $app fetch --quiet origin $branch
    if ($LASTEXITCODE -ne 0) { throw "git fetch failed ($LASTEXITCODE)." }
    $head   = (& git -C $app rev-parse HEAD).Trim()
    $remote = (& git -C $app rev-parse "origin/$branch").Trim()
    $built  = Read-Ref $installed
    if (-not $built) { $built = $head }
    if ($built -eq $remote) { exit 0 }
    if ((Read-Ref $failedRef) -eq $remote) { exit 0 }   # already failed; wait for a newer commit
    & git -C $app merge-base --is-ancestor $head $remote
    if ($LASTEXITCODE -ne 0) { throw "Local $($head.Substring(0,7)) is not behind origin/$branch $($remote.Substring(0,7)) (diverged); not updating." }

    Write-Log "Updating $branch $($built.Substring(0,7)) -> $($remote.Substring(0,7))."
    # Pull first so the newest update scripts run, then back up and update.
    & git -C $app pull --ff-only --quiet *>> $log
    if ($LASTEXITCODE -ne 0) { throw "git pull failed ($LASTEXITCODE)." }
    & $pwsh -NoProfile -NonInteractive -ExecutionPolicy Bypass -File (Join-Path $scripts 'backup.ps1') *>> $log
    if ($LASTEXITCODE -ne 0) { throw "Backup failed ($LASTEXITCODE); not updating." }
    # Mark the commit as failed before trying it, and clear the mark only on
    # success: a run killed part-way (task time limit) is then not retried
    # every two hours (18 Dec 2026: each retry stopped the portal again).
    Set-Content -Path $failedRef -Value $remote -Encoding ascii
    & $pwsh -NoProfile -NonInteractive -ExecutionPolicy Bypass -File (Join-Path $scripts 'update.ps1') *>> $log
    $code = $LASTEXITCODE
    if ($code -eq 0) { Remove-Item $failedRef -Force -ErrorAction SilentlyContinue }
    Write-Log "update.ps1 finished with exit code $code at $((& git -C $app rev-parse --short HEAD).Trim())."
    # A pending Windows restart is only logged, never acted on (Kunal, 16 Dec 2026).
    if (Test-PendingReboot) { Write-Log 'Windows reports a pending restart. Not restarting: the PC is restarted only with Kunal''s written approval.' }
    exit $code
} catch {
    Write-Log "Auto update failed: $($_.Exception.Message)"
    exit 1
}
