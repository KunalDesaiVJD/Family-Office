<#
.SYNOPSIS
  Pull the latest code, rebuild the portal, apply new database changes and restart it.
#>
. "$PSScriptRoot\common.ps1"
Assert-Admin

Write-Step 'Getting the latest code'
Invoke-InApp 'git' @('pull', '--ff-only')

Write-Step 'Stopping the portal'
Stop-Portal

Write-Step 'Rebuilding and applying database changes'
Build-Portal

Write-Step 'Starting the portal'
Start-ScheduledTask -TaskName $PortalTask
Start-Sleep -Seconds 5
& "$PSScriptRoot\check.ps1"
