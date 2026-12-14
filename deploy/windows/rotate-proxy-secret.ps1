<#
.SYNOPSIS
  Replaces the Vercel link key (proxy secret), restarts the portal and copies
  the new key to the clipboard so it can be pasted into Vercel.

.DESCRIPTION
  Use it whenever the key may have been seen by someone else. Until Vercel's
  FWOS_UPSTREAM_SECRET is updated and redeployed, the site cannot reach this PC.

.EXAMPLE
  pwsh -ExecutionPolicy Bypass -File "F:\Family Office\app\deploy\windows\rotate-proxy-secret.ps1"
#>
. "$PSScriptRoot\common.ps1"
Assert-Admin

Write-Step 'Creating a new Vercel link key'
Set-SecretFile 'proxy_secret' (New-HexSecret 32)
Write-Ok 'Saved in F:\Family Office\secrets\proxy_secret. The old key no longer works.'

Write-Step 'Restarting the portal with the new key'
Stop-Portal
if (Start-FwosTasks) { Write-Ok 'Portal answers.' } else { Write-Warn2 'Portal did not answer within a minute. Run check.ps1.' }

Set-Clipboard -Value (Get-SecretFile 'proxy_secret')
Write-Step 'Now update Vercel'
Write-Host @"
    The new key is on your clipboard. In Vercel, open the project > Settings >
    Environment Variables, edit FWOS_UPSTREAM_SECRET (Production), paste with
    Ctrl+V, save, then redeploy the latest Production deployment.
"@
