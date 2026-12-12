<#
.SYNOPSIS
  Nightly encrypted backup of the database and vault into F:\Family Office\backups,
  copied to the OneDrive folder. Runs from Task Scheduler at 01:00.

.DESCRIPTION
  A running database cannot be copied safely as files, so this takes a pg_dump
  and a copy of the vault's (already encrypted) storage, then encrypts both with
  AES-256-GCM using secrets\backup.key. Keeps 30 days locally and in OneDrive.
#>
. "$PSScriptRoot\common.ps1"
$cfg   = Get-FwosConfig
$stamp = Get-Date -Format 'yyyyMMdd-HHmm'
$work  = Join-Path $BackupDir "tmp-$stamp"
New-Item -ItemType Directory -Force -Path $work | Out-Null
Start-Transcript -Path (Join-Path $LogDir "backup-$stamp.log") | Out-Null

try {
    Push-Location $DeployDir
    try {
        & docker compose --env-file $ConfigFile exec -T postgres pg_dump -U fwos -d family_wealth_os -Fc -f /tmp/fwos.dump
        if ($LASTEXITCODE -ne 0) { throw 'pg_dump failed.' }
        $pg = (& docker compose --env-file $ConfigFile ps -q postgres).Trim()
        & docker cp "${pg}:/tmp/fwos.dump" (Join-Path $work 'database.dump')
        & docker compose --env-file $ConfigFile exec -T postgres rm -f /tmp/fwos.dump

        $vault = (& docker compose --env-file $ConfigFile ps -q vault).Trim()
        & docker cp "${vault}:/vault/file" (Join-Path $work 'vault')

        # Renew the backend's periodic vault token as part of the nightly run.
        $token = (Get-Content (Join-Path $SecretsDir 'api_vault_token') -Raw).Trim()
        & docker compose --env-file $ConfigFile exec -T -e "VAULT_TOKEN=$token" vault vault token renew *> $null
    } finally { Pop-Location }

    $zip = Join-Path $BackupDir "fwos-$stamp.zip"
    Compress-Archive -Path (Join-Path $work '*') -DestinationPath $zip -CompressionLevel Optimal

    # AES-256-GCM: file = nonce(12) | tag(16) | ciphertext
    $key   = [Convert]::FromBase64String((Get-Content (Join-Path $SecretsDir 'backup.key') -Raw).Trim())
    $plain = [IO.File]::ReadAllBytes($zip)
    $nonce = New-RandomSecret 12
    $tag   = [byte[]]::new(16)
    $ct    = [byte[]]::new($plain.Length)
    $aes   = [Security.Cryptography.AesGcm]::new($key, 16)
    $aes.Encrypt($nonce, $plain, $ct, $tag)
    $enc = "$zip.enc"
    [IO.File]::WriteAllBytes($enc, [byte[]]($nonce + $tag + $ct))
    Remove-Item $zip -Force

    Copy-Item $enc -Destination $cfg.FWOS_ONEDRIVE_BACKUP_DIR -Force
    Write-Ok "Backup written: $enc (copied to OneDrive folder)."

    foreach ($dir in @($BackupDir, $cfg.FWOS_ONEDRIVE_BACKUP_DIR)) {
        Get-ChildItem $dir -Filter 'fwos-*.zip.enc' | Where-Object LastWriteTime -lt (Get-Date).AddDays(-30) | Remove-Item -Force
    }
} finally {
    Remove-Item $work -Recurse -Force -ErrorAction SilentlyContinue
    Stop-Transcript | Out-Null
}
