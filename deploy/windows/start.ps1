<#
.SYNOPSIS
  Start Family Wealth OS after a restart and unlock the vault (needs two of the
  three unlock keys). Run before market open whenever the PC has rebooted.
#>
. "$PSScriptRoot\common.ps1"
Assert-Admin

Write-Step 'Starting database, cache and vault'
Invoke-Compose up -d postgres redis vault
Start-Sleep -Seconds 5

$status = Get-VaultStatus
if (-not $status.initialized) { throw 'Vault is not initialised. Run install.ps1.' }
while ($status.sealed) {
    $key = Read-Host -MaskInput ("Unlock key ({0} of {1} entered)" -f $status.progress, $status.t)
    Invoke-Vault operator unseal $key | Out-Null
    $status = Get-VaultStatus
}
Write-Ok 'Vault unlocked.'

# Keep the backend's periodic token alive.
$token = (Get-Content (Join-Path $SecretsDir 'api_vault_token') -Raw).Trim()
Push-Location $DeployDir
try { & docker compose --env-file $ConfigFile exec -T -e "VAULT_TOKEN=$token" vault vault token renew | Out-Null } finally { Pop-Location }

Write-Step 'Starting backend, portal and HTTPS proxy'
Invoke-Compose up -d --force-recreate api
Invoke-Compose up -d web proxy
& "$PSScriptRoot\check.ps1"
