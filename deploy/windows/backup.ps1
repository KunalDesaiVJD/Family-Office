<#
.SYNOPSIS
  Nightly encrypted backup of the database into F:\Family Office\backups,
  copied to the OneDrive folder. Runs from Task Scheduler at 01:00.

.DESCRIPTION
  Takes a pg_dump (a running database cannot be copied safely as files), then
  encrypts it with AES-256-GCM using secrets\backup.key. Keeps 30 days locally
  and in OneDrive.
#>
. "$PSScriptRoot\common.ps1"
$cfg   = Get-FwosConfig
$stamp = Get-Date -Format 'yyyyMMdd-HHmm'
New-Item -ItemType Directory -Force -Path $BackupDir, $LogDir, $TempDir | Out-Null
Start-Transcript -Path (Join-Path $LogDir "fwos-backup-$stamp.log") | Out-Null
Use-Runtime
$dump = Join-Path $TempDir "fwos-db-$stamp.dump"

try {
    $env:PGPASSWORD = Get-SecretFile 'db_password'
    & pg_dump -h 127.0.0.1 -U $DbUser -d $DbName -Fc -f $dump
    if ($LASTEXITCODE -ne 0) { throw 'pg_dump failed.' }

    # AES-256-GCM: file = nonce(12) | tag(16) | ciphertext
    $key   = [Convert]::FromBase64String((Get-SecretFile 'backup.key'))
    $plain = [IO.File]::ReadAllBytes($dump)
    $nonce = New-RandomSecret 12
    $tag   = [byte[]]::new(16)
    $ct    = [byte[]]::new($plain.Length)
    [Security.Cryptography.AesGcm]::new($key, 16).Encrypt($nonce, $plain, $ct, $tag)
    $enc = Join-Path $BackupDir "fwos-db-$stamp.dump.enc"
    [IO.File]::WriteAllBytes($enc, [byte[]]($nonce + $tag + $ct))

    Copy-Item $enc -Destination $cfg.FWOS_ONEDRIVE_BACKUP_DIR -Force
    Write-Ok "Backup written: $enc (copied to OneDrive folder)."

    foreach ($dir in @($BackupDir, $cfg.FWOS_ONEDRIVE_BACKUP_DIR)) {
        Get-ChildItem $dir -Filter 'fwos-db-*.dump.enc' | Where-Object LastWriteTime -lt (Get-Date).AddDays(-30) | Remove-Item -Force
    }
} finally {
    Remove-Item $dump -Force -ErrorAction SilentlyContinue
    Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue
    Stop-Transcript | Out-Null
}
