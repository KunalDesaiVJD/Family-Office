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

# Last run result of a task, and the last lines of its log.
function Show-TaskDetail([string]$TaskName, [string]$LogPrefix) {
    $info = Get-ScheduledTaskInfo -TaskName $TaskName -ErrorAction SilentlyContinue
    if ($info) { Write-Host ("    Task last run {0}, result 0x{1:X}" -f $info.LastRunTime, $info.LastTaskResult) }
    else { Write-Warn2 "Task '$TaskName' is not registered. Run restart.ps1." }
    $latest = Get-ChildItem $LogDir -Filter "$LogPrefix-*.log" -ErrorAction SilentlyContinue | Sort-Object LastWriteTime | Select-Object -Last 1
    if ($latest) { Get-Content $latest.FullName -Tail 8 | ForEach-Object { Write-Host "    $_" } }
    else { Write-Warn2 "No $LogPrefix log yet: the task never reached its script. Run restart.ps1." }
}

Write-Step 'Portal on this PC'
$portalUp = $false
$headers = @{ 'x-fwos-proxy-secret' = (Get-SecretFile 'proxy_secret') }
for ($i = 0; $i -lt 10 -and -not $portalUp; $i++) {
    try {
        $r = Invoke-WebRequest -Uri "http://127.0.0.1:$PortalPort/login" -Headers $headers -TimeoutSec 5
        Write-Ok "Portal answers (HTTP $($r.StatusCode))."; $portalUp = $true
    } catch { Start-Sleep -Seconds 3 }
}
if (-not $portalUp) {
    Write-Warn2 'Portal not answering. Details:'
    Show-TaskDetail $PortalTask 'fwos-portal'
    $failed = $true
}

Write-Step 'Angel engine'
$engine = Get-ScheduledTask -TaskName $EngineTask -ErrorAction SilentlyContinue
if ($engine -and $engine.State -eq 'Running') { Write-Ok 'Angel engine is running.' }
else { Write-Warn2 'Angel engine is not running. Details:'; $failed = $true }
Show-TaskDetail $EngineTask 'fwos-engine'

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
