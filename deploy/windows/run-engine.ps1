<#
.SYNOPSIS
  Runs the Angel engine on this PC (morning login, sync, order worker). Started
  by the "Family Wealth OS Angel Engine" task at boot; not meant to be run by hand.
#>
. "$PSScriptRoot\common.ps1"
Use-Runtime
$cfg = Get-FwosConfig
$env:DATABASE_URL     = Get-SecretFile 'database_url'
$env:FWOS_STATIC_IP   = $cfg.FWOS_STATIC_IP
$env:FWOS_SECRETS_DIR = $SecretsDir
$env:NODE_ENV         = 'production'

New-Item -ItemType Directory -Force -Path $LogDir | Out-Null
$log = Join-Path $LogDir ("fwos-engine-{0}.log" -f (Get-Date -Format 'yyyyMMdd'))
Push-Location $AppDir
try {
    & node (Join-Path $AppDir 'node_modules\tsx\dist\cli.mjs') 'apps\api\src\engine\main.ts' *>> $log
} finally { Pop-Location }
exit $LASTEXITCODE
