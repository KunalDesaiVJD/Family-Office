<#
.SYNOPSIS
  Add, list or remove the Angel One login keys for each family account.
  The keys stay on this PC only, encrypted.

.DESCRIPTION
  You type (or paste) each account's Angel client code, SmartAPI key, MPIN and
  TOTP seed. They are sealed with AES-256-GCM into secrets\angel-vault.json.
  The vault key is sealed with Windows DPAPI (this PC only) in
  secrets\angel-vault-master.key. Nothing is written to the database, logs,
  git or the cloud except the client code and which family member owns it.

.EXAMPLE
  pwsh -ExecutionPolicy Bypass -File "F:\Family Office\app\deploy\windows\angel-vault.ps1"            # add or update an account
  pwsh -ExecutionPolicy Bypass -File "F:\Family Office\app\deploy\windows\angel-vault.ps1" -Action list
  pwsh -ExecutionPolicy Bypass -File "F:\Family Office\app\deploy\windows\angel-vault.ps1" -Action remove
  pwsh -ExecutionPolicy Bypass -File "F:\Family Office\app\deploy\windows\angel-vault.ps1" -Action import -SourceCsv "F:\Family Office\temp\fwos-angel-import.csv"

  import reads a CSV with the columns ClientCode, Member, ApiKey, Mpin, TotpSeed
  (Member = the family member's name as shown in the portal), adds every row,
  never prints a secret, and deletes the CSV afterwards.
#>
param(
    [ValidateSet('add', 'list', 'remove', 'import')][string]$Action = 'add',
    [string]$SourceCsv
)
. "$PSScriptRoot\common.ps1"
Assert-Admin
Use-Runtime
Add-Type -AssemblyName System.Security.Cryptography.ProtectedData -ErrorAction SilentlyContinue

$VaultFile   = Join-Path $SecretsDir 'angel-vault.json'
$VaultKeyFile = Join-Path $SecretsDir 'angel-vault-master.key'
$Scope       = [Security.Cryptography.DataProtectionScope]::LocalMachine

function Get-VaultKey {
    if (-not (Test-Path $VaultKeyFile)) {
        $key = New-RandomSecret 32
        [IO.File]::WriteAllBytes($VaultKeyFile, [Security.Cryptography.ProtectedData]::Protect($key, $null, $Scope))
        Write-Ok 'Created a new vault key, sealed to this PC.'
        return $key
    }
    return [Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes($VaultKeyFile), $null, $Scope)
}

function Read-Vault {
    if (Test-Path $VaultFile) { return Get-Content $VaultFile -Raw | ConvertFrom-Json -AsHashtable }
    return @{ version = 1; accounts = @{} }
}

function Save-Vault($vault) {
    New-Item -ItemType Directory -Force -Path $TempDir | Out-Null
    $tmp = Join-Path $TempDir 'fwos-angel-vault.json'
    $vault | ConvertTo-Json -Depth 5 | Set-Content -Path $tmp -Encoding utf8
    Move-Item $tmp $VaultFile -Force
}

function Read-Secret([string]$Prompt) {
    $value = Read-Host -Prompt $Prompt -MaskInput
    return $value.Trim()
}

# Run SQL as the portal's database user; values are passed as psql variables.
function Invoke-Sql([string]$Sql, [hashtable]$Vars = @{}) {
    $env:PGPASSWORD = Get-SecretFile 'db_password'
    $psqlArgs = @('-h', '127.0.0.1', '-U', $DbUser, '-d', $DbName, '-v', 'ON_ERROR_STOP=1', '-tA', '-F', "`t")
    foreach ($k in $Vars.Keys) { $psqlArgs += @('-v', "$k=$($Vars[$k])") }
    try {
        $out = $Sql | & psql @psqlArgs -f -
        if ($LASTEXITCODE -ne 0) { throw 'Database update failed.' }
        return $out
    } finally { Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue }
}

function Restart-Engine {
    if (Get-ScheduledTask -TaskName $EngineTask -ErrorAction SilentlyContinue) {
        Stop-Engine
        Start-ScheduledTask -TaskName $EngineTask
        Write-Ok 'Angel engine restarted with the new keys.'
    }
}

function Get-Members {
    $tenant = (Invoke-Sql "SELECT id FROM ""Tenant"" WHERE slug = 'vj-desai-family';").Trim()
    if (-not $tenant) { throw 'The family is not set up in the database yet. Run install.ps1 first.' }
    $script:TenantId = $tenant
    return @(Invoke-Sql @"
SELECT id, name FROM "FamilyMember" WHERE "tenantId" = :'t' ORDER BY name;
"@ @{ t = $tenant } | Where-Object { $_ })
}

# Validate, encrypt into the vault and link the account in the portal. Never prints a secret.
function Save-Account($vault, [string]$code, [string[]]$member, [string]$apiKey, [string]$mpin, [string]$seed) {
    $code   = $code.Trim().ToUpper()
    $apiKey = $apiKey.Trim(); $mpin = $mpin.Trim()
    $seed   = ($seed -replace '\s', '').ToUpper()
    if ($code -notmatch '^[A-Z0-9]{3,20}$') { throw 'A client code has only letters and digits.' }
    if (-not $apiKey) { throw 'The SmartAPI key is required.' }
    if ($mpin -notmatch '^\d{4,6}$') { throw 'The MPIN is 4 to 6 digits.' }
    if ($seed -notmatch '^[A-Z2-7]{16,}=*$') { throw 'The TOTP seed is the long code of letters A-Z and digits 2-7.' }

    $key   = Get-VaultKey
    $plain = [Text.Encoding]::UTF8.GetBytes((@{ apiKey = $apiKey; mpin = $mpin; totpSeed = $seed } | ConvertTo-Json -Compress))
    $nonce = New-RandomSecret 12
    $tag   = [byte[]]::new(16)
    $ct    = [byte[]]::new($plain.Length)
    [Security.Cryptography.AesGcm]::new($key, 16).Encrypt($nonce, $plain, $ct, $tag)
    [Array]::Clear($key, 0, $key.Length); [Array]::Clear($plain, 0, $plain.Length)

    $vault.accounts[$code] = @{
        nonce = [Convert]::ToBase64String($nonce)
        tag   = [Convert]::ToBase64String($tag)
        data  = [Convert]::ToBase64String($ct)
    }
    Save-Vault $vault
    Write-Ok "Keys for $code saved in the office vault."

    Invoke-Sql @"
INSERT INTO "BrokerAccount" (id, "tenantId", "memberId", "ownerName", broker, "clientCode", "credentialRef", "connectionStatus", "pendingAuth", "createdAt", "updatedAt")
VALUES ('ba_angel_' || lower(:'cc'), :'t', :'m', :'owner', 'Angel One', :'cc', 'vault:angel/' || :'cc', 'AUTH_REQUIRED', true, now(), now())
ON CONFLICT (id) DO UPDATE SET "memberId" = EXCLUDED."memberId", "ownerName" = EXCLUDED."ownerName",
  "credentialRef" = EXCLUDED."credentialRef", "connectionStatus" = 'AUTH_REQUIRED', "syncError" = NULL, "updatedAt" = now();
"@ @{ cc = $code; t = $script:TenantId; m = $member[0]; owner = $member[1] } | Out-Null
    Write-Ok "Linked $code to $($member[1]) in the portal."
}

$vault = Read-Vault

switch ($Action) {
    'list' {
        $rows = Invoke-Sql @"
SELECT b."clientCode", COALESCE(m.name, b."ownerName"), b."connectionStatus", COALESCE(to_char(b."lastSyncedAt" AT TIME ZONE 'Asia/Kolkata', 'DD Mon HH24:MI'), 'never')
FROM "BrokerAccount" b LEFT JOIN "FamilyMember" m ON m.id = b."memberId"
WHERE b."credentialRef" LIKE 'vault:angel/%' ORDER BY 2;
"@
        Write-Step 'Angel accounts in the vault'
        foreach ($code in $vault.accounts.Keys) {
            $row = $rows | Where-Object { $_ -like "$code`t*" } | Select-Object -First 1
            $f = if ($row) { $row -split "`t" } else { @($code, '(not linked)', '', '') }
            Write-Host ("    {0,-12} {1,-28} {2,-14} last sync {3}" -f $f[0], $f[1], $f[2], $f[3])
        }
        if ($vault.accounts.Count -eq 0) { Write-Warn2 'No accounts yet. Run this script without -Action to add one.' }
    }

    'remove' {
        $code = (Read-Host 'Angel client code to remove').Trim().ToUpper()
        if (-not $vault.accounts.ContainsKey($code)) { throw "$code is not in the vault." }
        $vault.accounts.Remove($code)
        Save-Vault $vault
        Invoke-Sql @"
UPDATE "BrokerAccount" SET "credentialRef" = NULL, "connectionStatus" = 'DISCONNECTED', "updatedAt" = now()
WHERE "clientCode" = :'cc' AND "credentialRef" LIKE 'vault:angel/%';
"@ @{ cc = $code } | Out-Null
        Write-Ok "Removed $code. Its history stays in the portal."
        Restart-Engine
    }

    'add' {
        $members = Get-Members
        Write-Step 'Add or update an Angel account'
        Write-Host '    Copy each value from your own files. What you type is hidden and never shown again.'
        $code = (Read-Host '    Angel client code (e.g. A123456)').Trim().ToUpper()
        for ($i = 0; $i -lt $members.Count; $i++) { Write-Host ("      {0,2}. {1}" -f ($i + 1), ($members[$i] -split "`t")[1]) }
        $pick = [int](Read-Host '    Which family member or HUF owns this account? (number)')
        if ($pick -lt 1 -or $pick -gt $members.Count) { throw 'Pick a number from the list.' }
        $member = $members[$pick - 1] -split "`t"
        $apiKey = Read-Secret '    SmartAPI key (from smartapi.angelone.in > My APIs)'
        $mpin   = Read-Secret '    Angel MPIN (4 digits)'
        $seed   = Read-Secret '    TOTP seed (the text code shown when you enabled TOTP)'
        Save-Account $vault $code $member $apiKey $mpin $seed
        $apiKey = $null; $mpin = $null; $seed = $null
        Restart-Engine
    }

    'import' {
        if (-not $SourceCsv -or -not (Test-Path $SourceCsv)) { throw 'Give -SourceCsv with the path of the CSV to import.' }
        try {
            $members = Get-Members
            $rows = @(Import-Csv $SourceCsv)
            Write-Step "Importing $($rows.Count) Angel account(s)"
            foreach ($r in $rows) {
                $name = "$($r.Member)".Trim()
                $hit = @($members | Where-Object { ($_ -split "`t")[1] -eq $name })
                if ($hit.Count -ne 1) { $hit = @($members | Where-Object { ($_ -split "`t")[1] -like "*$name*" }) }
                if ($hit.Count -ne 1) { Write-Warn2 "Skipped $($r.ClientCode): no single family member matches '$name'."; continue }
                try { Save-Account $vault "$($r.ClientCode)" ($hit[0] -split "`t") "$($r.ApiKey)" "$($r.Mpin)" "$($r.TotpSeed)" }
                catch { Write-Warn2 "Skipped $($r.ClientCode): $($_.Exception.Message)" }
            }
            $rows = $null
        } finally { Remove-Item $SourceCsv -Force -ErrorAction SilentlyContinue }
        Restart-Engine
    }

}
Clear-TempDir
