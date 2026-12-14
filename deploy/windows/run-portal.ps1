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
$log = Join-Path $LogDir ("fwos-portal-{0}.log" -f (Get-Date -Format 'yyyyMMdd'))
Write-TaskLog $log "Portal starting (PowerShell $($PSVersionTable.PSVersion), user $env:USERNAME)."
try {
    Use-Runtime
    Set-PortalEnv
    $env:NODE_ENV = 'production'
    $env:HOSTNAME = '127.0.0.1'
    $env:PORT     = "$PortalPort"
    if (-not (Test-Path (Join-Path $ServerDir 'server.js'))) { throw "The portal is not built ($ServerDir\server.js is missing). Run update.ps1." }
    Push-Location $ServerDir
    try { & (Join-Path $NodeDir 'node.exe') server.js *>> $log }
    finally { Pop-Location }
    Write-TaskLog $log "Portal stopped (exit code $LASTEXITCODE)."
    exit $LASTEXITCODE
} catch {
    Write-TaskLog $log "Portal could not start: $($_.Exception.Message)"
    exit 1
}
