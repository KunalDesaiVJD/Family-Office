<#
.SYNOPSIS
  Re-registers and restarts the portal and Angel engine tasks, then runs the
  health check. Use it when check.ps1 says the portal or engine is not running.

.EXAMPLE
  pwsh -ExecutionPolicy Bypass -File "F:\Family Office\app\deploy\windows\restart.ps1"
#>
. "$PSScriptRoot\common.ps1"
Assert-Admin

Write-Step 'Registering the background tasks'
Register-BootTask $PortalTask 'run-portal.ps1'
Register-BootTask $EngineTask 'run-engine.ps1'
Register-BackupTask
Register-WatchdogTask
Write-Ok "Tasks use $(Get-PwshPath)."

Write-Step 'Restarting the portal and the Angel engine'
Stop-Portal; Stop-Engine
if (Start-FwosTasks) { Write-Ok 'Portal answers.' } else { Write-Warn2 'Portal did not answer within a minute.' }

& "$PSScriptRoot\check.ps1"
