<#
.SYNOPSIS
  Decrypt a backup made by backup.ps1 and restore the database (and optionally the vault).
  Stops the backend and portal while restoring.
#>
param(
    [Parameter(Mandatory)][string]$BackupFile,
    [switch]$IncludeVault
)
. "$PSScriptRoot\common.ps1"
Assert-Admin

$key  = [Convert]::FromBase64String((Get-Content (Join-Path $SecretsDir 'backup.key') -Raw).Trim())
$all  = [IO.File]::ReadAllBytes($BackupFile)
$nonce = $all[0..11]; $tag = $all[12..27]; $ct = $all[28..($all.Length - 1)]
$plain = [byte[]]::new($ct.Length)
[Security.Cryptography.AesGcm]::new($key, 16).Decrypt([byte[]]$nonce, [byte[]]$ct, [byte[]]$tag, $plain)

$work = Join-Path $BackupDir ("restore-" + (Get-Date -Format 'yyyyMMdd-HHmmss'))
New-Item -ItemType Directory -Force -Path $work | Out-Null
$zip = Join-Path $work 'backup.zip'
[IO.File]::WriteAllBytes($zip, $plain)
Expand-Archive $zip -DestinationPath $work

Write-Step 'Stopping backend and portal'
Invoke-Compose stop api web proxy

Push-Location $DeployDir
try {
    $pg = (& docker compose --env-file $ConfigFile ps -q postgres).Trim()
    & docker cp (Join-Path $work 'database.dump') "${pg}:/tmp/restore.dump"
    & docker compose --env-file $ConfigFile exec -T postgres pg_restore -U fwos -d family_wealth_os --clean --if-exists /tmp/restore.dump
    & docker compose --env-file $ConfigFile exec -T postgres rm -f /tmp/restore.dump
    if ($IncludeVault) {
        & docker compose --env-file $ConfigFile stop vault
        $vault = (& docker compose --env-file $ConfigFile ps -aq vault).Trim()
        & docker cp (Join-Path $work 'vault\.') "${vault}:/vault/file"
    }
} finally { Pop-Location }
Remove-Item $work -Recurse -Force
Write-Ok 'Restore complete. Run start.ps1 to unlock the vault and start the portal.'
