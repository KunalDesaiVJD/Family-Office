<#
.SYNOPSIS
  Health check: containers, vault, portal, backend, and the public IP that Angel will see.
#>
. "$PSScriptRoot\common.ps1"
$cfg = Get-FwosConfig
$failed = $false

Write-Step 'Containers'
Push-Location $DeployDir
try { & docker compose --env-file $ConfigFile ps --format 'table {{.Service}}\t{{.State}}\t{{.Status}}' } finally { Pop-Location }

Write-Step 'Vault'
$v = Get-VaultStatus
if ($v.sealed) { Write-Warn2 'Vault is LOCKED. Run start.ps1 and enter two unlock keys.'; $failed = $true } else { Write-Ok 'Vault unlocked.' }

Write-Step 'Portal and backend'
try {
    $h = Invoke-RestMethod -Uri "https://$($cfg.FWOS_HOSTNAME)/health" -SkipCertificateCheck -TimeoutSec 10
    Write-Ok "Backend status: $($h.status); portal login configured: $($h.portalLoginConfigured)"
} catch {
    Write-Warn2 "Could not reach https://$($cfg.FWOS_HOSTNAME)/health. Check that the name points to this PC (hosts file or router DNS)."
    $failed = $true
}

Write-Step 'Public IP (must match the static IP registered with Angel)'
try {
    $ip = (Invoke-RestMethod -Uri 'https://api.ipify.org' -TimeoutSec 10).ToString().Trim()
    if ($ip -eq $cfg.FWOS_STATIC_IP) { Write-Ok "Outgoing IP $ip matches." }
    else { Write-Warn2 "Outgoing IP is $ip but Angel is registered with $($cfg.FWOS_STATIC_IP). Orders would be rejected. Check the internet line / failover."; $failed = $true }
} catch { Write-Warn2 'Could not determine the public IP.'; $failed = $true }

if ($failed) { exit 1 } else { Write-Host "`nAll checks passed." -ForegroundColor Green }
