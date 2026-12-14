<#
.SYNOPSIS
  Runs the portal on this PC. Started by the "Family Wealth OS Portal" task at
  boot; not meant to be run by hand.

.DESCRIPTION
  The portal listens on 127.0.0.1 only, so nothing on the network can reach it
  directly. The Tailscale Funnel passes the Vercel site's requests to it, and
  it refuses any request without the Vercel proxy secret.
#>
. "$PSScriptRoot\common.ps1"
Use-Runtime
Set-PortalEnv
$env:NODE_ENV = 'production'
$env:HOSTNAME = '127.0.0.1'
$env:PORT     = "$PortalPort"

New-Item -ItemType Directory -Force -Path $LogDir | Out-Null
$log = Join-Path $LogDir ("fwos-portal-{0}.log" -f (Get-Date -Format 'yyyyMMdd'))
Push-Location $ServerDir
try {
    & node server.js *>> $log
} finally { Pop-Location }
exit $LASTEXITCODE
