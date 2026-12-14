<#
.SYNOPSIS
  Decrypt a backup made by backup.ps1 and restore the database. Stops the portal while restoring.
#>
param([Parameter(Mandatory)][string]$BackupFile)
. "$PSScriptRoot\common.ps1"
Assert-Admin
Use-Runtime

$key   = [Convert]::FromBase64String((Get-SecretFile 'backup.key'))
$all   = [IO.File]::ReadAllBytes($BackupFile)
$nonce = [byte[]]$all[0..11]; $tag = [byte[]]$all[12..27]; $ct = [byte[]]$all[28..($all.Length - 1)]
$plain = [byte[]]::new($ct.Length)
[Security.Cryptography.AesGcm]::new($key, 16).Decrypt($nonce, $ct, $tag, $plain)
New-Item -ItemType Directory -Force -Path $TempDir | Out-Null
$dump = Join-Path $TempDir ("fwos-restore-" + (Get-Date -Format 'yyyyMMdd-HHmm') + '.dump')
[IO.File]::WriteAllBytes($dump, $plain)

try {
    Write-Step 'Stopping the portal'
    Stop-Portal
    Write-Step 'Restoring the database'
    $env:PGPASSWORD = Get-SecretFile 'db_password'
    & pg_restore -h 127.0.0.1 -U $DbUser -d $DbName --clean --if-exists $dump
    if ($LASTEXITCODE -ne 0) { throw 'pg_restore failed.' }
} finally {
    Remove-Item $dump -Force -ErrorAction SilentlyContinue
    Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue
}
Start-ScheduledTask -TaskName $PortalTask
Write-Ok 'Restore complete. The portal is starting again.'
