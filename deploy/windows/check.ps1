<#
.SYNOPSIS
  Health check: database, portal, Tailscale Funnel, and the public IP that Angel will see.
#>
. "$PSScriptRoot\common.ps1"
$cfg = Get-FwosConfig
$failed = $false

Write-Step 'Database'
$svc = Get-Service $PgService -ErrorAction SilentlyContinue
if ($svc -and $svc.Status -eq 'Running') { Write-Ok 'PostgreSQL is running.' }
else { Write-Warn2 "PostgreSQL service $PgService is not running. Run: Start-Service $PgService"; $failed = $true }

Write-Step 'Portal on this PC'
try {
    $headers = @{ 'x-fwos-proxy-secret' = (Get-SecretFile 'proxy_secret') }
    $r = Invoke-WebRequest -Uri "http://127.0.0.1:$PortalPort/login" -Headers $headers -TimeoutSec 15
    Write-Ok "Portal answers (HTTP $($r.StatusCode))."
} catch {
    Write-Warn2 "Portal not answering. See the latest file in $LogDir, or run: Start-ScheduledTask '$PortalTask'"
    $failed = $true
}

Write-Step 'Angel engine'
$engine = Get-ScheduledTask -TaskName $EngineTask -ErrorAction SilentlyContinue
if ($engine -and $engine.State -eq 'Running') { Write-Ok 'Angel engine is running.' }
else { Write-Warn2 "Angel engine is not running. Run: Start-ScheduledTask '$EngineTask'"; $failed = $true }
$latestLog = Get-ChildItem $LogDir -Filter 'fwos-engine-*.log' -ErrorAction SilentlyContinue | Sort-Object LastWriteTime | Select-Object -Last 1
if ($latestLog) { Get-Content $latestLog.FullName -Tail 5 | ForEach-Object { Write-Host "    $_" } }

Write-Step 'Link from the Vercel site (Tailscale Funnel)'
$funnel = & tailscale funnel status 2>&1 | Out-String
if ($funnel -match 'https://\S+') { Write-Ok "Funnel on: $($Matches[0])" }
else { Write-Warn2 "Funnel is off. Run: tailscale funnel --bg $PortalPort"; $failed = $true }

Write-Step 'Public IP (must match the static IP registered with Angel)'
try {
    $ip = (Invoke-RestMethod -Uri 'https://api.ipify.org' -TimeoutSec 10).ToString().Trim()
    if ($ip -eq $cfg.FWOS_STATIC_IP) { Write-Ok "Outgoing IP $ip matches." }
    else { Write-Warn2 "Outgoing IP is $ip but Angel is registered with $($cfg.FWOS_STATIC_IP). Orders would be rejected. Check the internet line / failover."; $failed = $true }
} catch { Write-Warn2 'Could not determine the public IP.'; $failed = $true }

if ($failed) { exit 1 } else { Write-Host "`nAll checks passed." -ForegroundColor Green }
