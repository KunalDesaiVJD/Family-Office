<#
.SYNOPSIS
  Pull the latest code, rebuild the portal, apply new database changes and restart it.
#>
. "$PSScriptRoot\common.ps1"
Assert-Admin

Write-Step 'Getting the latest code'
Invoke-InApp 'git' @('pull', '--ff-only')

Write-Step 'Stopping the portal and the Angel engine'
Stop-Portal; Stop-Engine

Write-Step 'Rebuilding and applying database changes'
Build-Portal

Write-Step 'Starting the portal and the Angel engine'
Start-ScheduledTask -TaskName $PortalTask
Start-ScheduledTask -TaskName $EngineTask
Start-Sleep -Seconds 5
& "$PSScriptRoot\check.ps1"
