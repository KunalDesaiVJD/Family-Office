<#
.SYNOPSIS
  Runs the Angel engine on this PC (morning login, sync, order worker). Started
  by the "Family Wealth OS Angel Engine" task at boot; not meant to be run by hand.
#>
. "$PSScriptRoot\common.ps1"
$log = Join-Path $LogDir ("fwos-engine-{0}.log" -f (Get-Date -Format 'yyyyMMdd'))
Write-TaskLog $log "Engine starting (PowerShell $($PSVersionTable.PSVersion), user $env:USERNAME)."
try {
    Use-Runtime
    $cfg = Get-FwosConfig
    $env:DATABASE_URL     = Get-SecretFile 'database_url'
    $env:FWOS_STATIC_IP   = $cfg.FWOS_STATIC_IP
    $env:FWOS_SECRETS_DIR = $SecretsDir
    $env:FWOS_ROOT        = $Root                          # Angel Reports and Contract Notes are watched here
    $env:NODE_ENV         = 'production'
    $env:FWOS_PWSH        = Join-Path $PSHOME 'pwsh.exe'   # used to open the vault key
    $tsx = Join-Path $AppDir 'node_modules\tsx\dist\cli.mjs'
    if (-not (Test-Path $tsx)) { throw "$tsx is missing. Run update.ps1." }
    Push-Location $AppDir
    try { & (Join-Path $NodeDir 'node.exe') $tsx 'apps\api\src\engine\main.ts' *>> $log }
    finally { Pop-Location }
    Write-TaskLog $log "Engine stopped (exit code $LASTEXITCODE)."
    exit $LASTEXITCODE
} catch {
    Write-TaskLog $log "Engine could not start: $($_.Exception.Message)"
    exit 1
}
