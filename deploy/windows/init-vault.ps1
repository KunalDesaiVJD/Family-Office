<#
.SYNOPSIS
  First-time vault setup: unlock keys, secrets engine, read-only token for the backend,
  and the portal's 2FA encryption key. Called by install.ps1; does nothing if already done.
#>
. "$PSScriptRoot\common.ps1"
Assert-Admin

$status = Get-VaultStatus
if ($status.initialized) {
    Write-Ok 'Vault already initialised.'
    return
}

$init = (Invoke-Vault operator init -key-shares=3 -key-threshold=2 -format=json | Out-String | ConvertFrom-Json)
$keys = $init.unseal_keys_b64
$root = $init.root_token

Write-Host ''
Write-Host '  VAULT UNLOCK KEYS. Write each one on paper now and give them to three trusted people.' -ForegroundColor Yellow
Write-Host '  Any two are needed to unlock the vault after every restart. They are NOT saved anywhere.' -ForegroundColor Yellow
for ($i = 0; $i -lt $keys.Count; $i++) { Write-Host ("  Key {0}: {1}" -f ($i + 1), $keys[$i]) }
Write-Host ''
Read-Host '  Press Enter once all three keys are written down'
Clear-Host

Invoke-Vault operator unseal $keys[0] | Out-Null
Invoke-Vault operator unseal $keys[1] | Out-Null

function Invoke-RootVault {
    param([Parameter(ValueFromRemainingArguments)][string[]]$Rest)
    Push-Location $DeployDir
    try {
        $out = & docker compose --env-file $ConfigFile exec -T -e "VAULT_TOKEN=$root" vault vault @Rest
        if ($LASTEXITCODE -ne 0) { throw "vault $($Rest[0]) failed ($LASTEXITCODE)." }
        return $out
    } finally { Pop-Location }
}

Invoke-RootVault secrets enable -path=secret kv-v2 | Out-Null

# Backend may only read portal settings and Angel login secrets.
$policy = @'
path "secret/data/portal" { capabilities = ["read"] }
path "secret/data/angel/*" { capabilities = ["read"] }
'@
Push-Location $DeployDir
try {
    $policy | & docker compose --env-file $ConfigFile exec -T -e "VAULT_TOKEN=$root" vault vault policy write fwos-api -
} finally { Pop-Location }

$authKey = [Convert]::ToBase64String((New-RandomSecret 32))
Invoke-RootVault kv put secret/portal "auth_encryption_key=$authKey" | Out-Null

$token = (Invoke-RootVault token create -policy=fwos-api -period=768h -orphan -format=json | Out-String | ConvertFrom-Json).auth.client_token
Set-SecretFile 'api_vault_token' $token

# The root token is not kept: a new one can be generated later from two unlock keys.
Invoke-RootVault token revoke -self | Out-Null
Write-Ok 'Vault initialised, backend token issued, root token revoked.'
