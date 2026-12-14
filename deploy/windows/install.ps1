<#
.SYNOPSIS
  One-time setup of Family Wealth OS on this Windows PC (the office server).
  No Docker or WSL: everything runs as normal Windows programs, and every
  file lives under F:\Family Office.

.DESCRIPTION
  1. Downloads Node.js (portable) into F:\Family Office\runtime\node.
  2. Installs PostgreSQL into F:\Family Office\runtime\postgresql with its data
     in F:\Family Office\data\postgresql, reachable from this PC only.
  3. Creates the secrets in F:\Family Office\secrets (Administrators only).
  4. Builds the portal, applies the database schema and creates your admin login.
  5. Starts the portal at every boot (on 127.0.0.1 only) and publishes it to the
     Vercel site through Tailscale Funnel.
  6. Schedules a nightly encrypted backup.
  Safe to re-run: existing data and secrets are kept.

.EXAMPLE
  pwsh -ExecutionPolicy Bypass -File "F:\Family Office\app\deploy\windows\install.ps1" -StaticIp <your-static-ip>
#>
param(
    # The office's static public IPv4, registered on every member's SmartAPI app.
    [Parameter(Mandatory)][ipaddress]$StaticIp,
    # The site(s) family members open. Comma-separated host names.
    [string]$PublicHosts = 'familyoffice-ten.vercel.app',
    # Folder that OneDrive already backs up; encrypted nightly backups are copied here.
    [string]$OneDriveBackupDir = (Join-Path ($env:OneDrive ?? "$env:USERPROFILE\OneDrive") 'Family Office Backups')
)
. "$PSScriptRoot\common.ps1"
Assert-Admin
if (-not (Test-Path (Join-Path $AppDir 'package.json'))) { throw "Copy the repository into $AppDir first." }

Write-Step "Creating folders under $Root"
foreach ($d in @($RuntimeDir, $DataDir, $BackupDir, $LogDir, $ConfigDir, $TempDir, $OneDriveBackupDir)) { New-Item -ItemType Directory -Force -Path $d | Out-Null }
Protect-Folder $SecretsDir
Write-Ok 'Secrets folder locked to Administrators and SYSTEM.'

Write-Step 'Writing settings (no secrets in this file)'
@(
    "FWOS_STATIC_IP=$StaticIp"
    "FWOS_PUBLIC_HOSTS=$PublicHosts"
    "FWOS_ONEDRIVE_BACKUP_DIR=$OneDriveBackupDir"
) | Set-Content -Path $ConfigFile -Encoding utf8
Write-Ok $ConfigFile

Write-Step 'Generating secrets (kept if they already exist)'
$dbUrlFile = Join-Path $SecretsDir 'database_url'
if ((Test-Path $dbUrlFile) -and ((Get-Content $dbUrlFile -Raw) -match '@postgres:')) {
    # Left over from the earlier Docker setup, which never held data.
    Remove-Item (Join-Path $SecretsDir '*') -Include 'database_url', 'db_password', 'api_vault_token' -Force
}
if (-not (Test-Path (Join-Path $SecretsDir 'postgres_superuser'))) { Set-SecretFile 'postgres_superuser' (New-HexSecret 24) }
if (-not (Test-Path (Join-Path $SecretsDir 'db_password'))) {
    $pw = New-HexSecret 24
    Set-SecretFile 'db_password' $pw
    Set-SecretFile 'database_url' "postgresql://${DbUser}:$pw@127.0.0.1:5432/${DbName}?schema=public"
}
if (-not (Test-Path (Join-Path $SecretsDir 'auth_encryption_key'))) {
    # Encrypts each portal user's 2FA seed. Losing it means everyone re-enrols 2FA.
    Set-SecretFile 'auth_encryption_key' ([Convert]::ToBase64String((New-RandomSecret 32)))
}
if (-not (Test-Path (Join-Path $SecretsDir 'proxy_secret'))) {
    # Shared with the Vercel site so the PC accepts requests only from it.
    Set-SecretFile 'proxy_secret' (New-HexSecret 32)
}
if (-not (Test-Path (Join-Path $SecretsDir 'backup.key'))) {
    Set-SecretFile 'backup.key' ([Convert]::ToBase64String((New-RandomSecret 32)))
    Write-Warn2 "A backup key was created in $SecretsDir\backup.key. Copy it to a USB drive kept in a safe: without it, backups cannot be restored on another PC."
}

Write-Step 'Node.js (portable, in F:\Family Office\runtime\node)'
if (-not (Test-Path (Join-Path $NodeDir 'node.exe'))) {
    $index = Invoke-RestMethod 'https://nodejs.org/dist/index.json'
    $ver   = ($index | Where-Object { $_.lts } | Select-Object -First 1).version
    $name  = "node-$ver-win-x64"
    $zip   = Join-Path $TempDir "$name.zip"
    Invoke-WebRequest "https://nodejs.org/dist/$ver/$name.zip" -OutFile $zip
    $sums  = (Invoke-RestMethod "https://nodejs.org/dist/$ver/SHASUMS256.txt") -split "`n"
    $want  = (($sums | Where-Object { $_ -match " $name\.zip$" }) -split '\s+')[0]
    if ((Get-FileHash $zip -Algorithm SHA256).Hash -ne $want.ToUpper()) { throw 'Node.js download failed its checksum.' }
    Expand-Archive $zip -DestinationPath $TempDir -Force
    if (Test-Path $NodeDir) { Remove-Item $NodeDir -Recurse -Force }
    Move-Item (Join-Path $TempDir $name) $NodeDir
    Remove-Item $zip -Force
}
Write-Ok ("Node.js " + (& (Join-Path $NodeDir 'node.exe') --version))

Write-Step 'PostgreSQL (program in runtime\postgresql, data in data\postgresql)'
if (-not (Get-Service $PgService -ErrorAction SilentlyContinue)) {
    $super = Get-SecretFile 'postgres_superuser'
    $override = @(
        '--mode unattended --unattendedmodeui none'
        "--prefix `"$PgDir`" --datadir `"$PgDataDir`""
        "--servicename $PgService --serverport 5432"
        "--superpassword $super"
        '--enable-components server,commandlinetools --disable-components pgAdmin,stackbuilder'
    ) -join ' '
    winget install --id PostgreSQL.PostgreSQL.17 -e --accept-source-agreements --accept-package-agreements --override $override
    if (-not (Get-Service $PgService -ErrorAction SilentlyContinue)) { throw 'PostgreSQL did not install. See the winget output above.' }
}
Use-Runtime
$env:PGPASSWORD = Get-SecretFile 'postgres_superuser'
$psql = @('-h', '127.0.0.1', '-U', 'postgres', '-v', 'ON_ERROR_STOP=1', '-tAc')
# Only this PC may connect to the database.
& psql @psql "ALTER SYSTEM SET listen_addresses = 'localhost'" | Out-Null
Restart-Service $PgService
Start-Sleep -Seconds 3
$dbPw = Get-SecretFile 'db_password'
if (-not (& psql @psql "SELECT 1 FROM pg_roles WHERE rolname = '$DbUser'")) {
    & psql @psql "CREATE ROLE $DbUser LOGIN PASSWORD '$dbPw'" | Out-Null
}
if (-not (& psql @psql "SELECT 1 FROM pg_database WHERE datname = '$DbName'")) {
    & psql @psql "CREATE DATABASE $DbName OWNER $DbUser" | Out-Null
}
Remove-Item Env:PGPASSWORD
Write-Ok "Database $DbName ready on 127.0.0.1:5432 (this PC only)."

Write-Step 'Building the portal and applying the database schema (takes a few minutes)'
Stop-Portal
Build-Portal

$adminFlag = Join-Path $ConfigDir 'admin-created.flag'
if (-not (Test-Path $adminFlag)) {
    Write-Step 'Portal sign-in'
    Write-Warn2 'Create your Family Admin login now (email, name, password). 2FA is set up at first sign-in.'
    Invoke-InApp 'npm.cmd' @('run', 'admin:create')
    Set-Content -Path $adminFlag -Value (Get-Date -Format o)
}

Write-Step 'Starting the portal at every boot'
$action   = New-ScheduledTaskAction -Execute 'pwsh.exe' -Argument "-NoProfile -ExecutionPolicy Bypass -File `"$PSScriptRoot\run-portal.ps1`""
$trigger  = New-ScheduledTaskTrigger -AtStartup
$settings = New-ScheduledTaskSettingsSet -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit ([TimeSpan]::Zero) -StartWhenAvailable
Register-ScheduledTask -TaskName $PortalTask -Action $action -Trigger $trigger -Settings $settings -User 'SYSTEM' -RunLevel Highest -Force | Out-Null
Stop-Portal
Start-ScheduledTask -TaskName $PortalTask
Write-Ok "Portal running on 127.0.0.1:$PortalPort (not reachable from the network directly)."

Write-Step 'Tailscale Funnel: the secure link from the Vercel site to this PC'
if (-not (Get-Command tailscale -ErrorAction SilentlyContinue)) {
    winget install --id Tailscale.Tailscale -e --accept-source-agreements --accept-package-agreements
    $env:Path += ';C:\Program Files\Tailscale'
}
& tailscale status *> $null
if ($LASTEXITCODE -ne 0) {
    Write-Warn2 'Sign in to Tailscale now (a browser window opens), then come back here.'
    & tailscale up
}
Write-Warn2 'If a link appears asking you to enable Funnel, open it, click Enable, and wait here.'
& tailscale funnel --bg $PortalPort
if ($LASTEXITCODE -ne 0) { throw 'Tailscale Funnel did not start. Enable Funnel for this PC in the Tailscale admin console and re-run.' }
$dns = ((& tailscale status --json | ConvertFrom-Json).Self.DNSName).TrimEnd('.')

Write-Step 'Nightly encrypted backup at 01:00'
$bAction  = New-ScheduledTaskAction -Execute 'pwsh.exe' -Argument "-NoProfile -ExecutionPolicy Bypass -File `"$PSScriptRoot\backup.ps1`""
$bTrigger = New-ScheduledTaskTrigger -Daily -At 1:00am
Register-ScheduledTask -TaskName 'Family Wealth OS Backup' -Action $bAction -Trigger $bTrigger -User 'SYSTEM' -RunLevel Highest -Force | Out-Null
Write-Ok 'Scheduled task "Family Wealth OS Backup" registered.'

Write-Step 'Tidying F:\Family Office (leftovers from the earlier Docker setup)'
foreach ($old in @('fwos.env', 'admin-created.flag')) {
    $p = Join-Path $Root $old
    if (Test-Path $p) { Remove-Item $p -Force; Write-Ok "Removed old $old." }
}
Copy-Item (Join-Path $PSScriptRoot 'FOLDER-GUIDE.md') (Join-Path $Root 'README.md') -Force
Clear-TempDir
Get-NetFirewallRule -DisplayName 'Family Wealth OS HTTPS' -ErrorAction SilentlyContinue | Remove-NetFirewallRule
$hosts = "$env:SystemRoot\System32\drivers\etc\hosts"
$lines = Get-Content $hosts
$kept  = $lines | Where-Object { $_ -notmatch '\sfamilyoffice\.local(\s|$)' }
if ($kept.Count -ne $lines.Count) { Set-Content $hosts $kept; Write-Ok 'Removed the familyoffice.local hosts entry.' }

Write-Step 'Last step: connect the Vercel site to this PC'
Set-Clipboard -Value (Get-SecretFile 'proxy_secret')
Write-Host @"
    In Vercel, open the project behind $($PublicHosts.Split(',')[0]) > Settings > Environment Variables,
    and add these two for Production, then redeploy:

      FWOS_UPSTREAM_ORIGIN = https://$dns
      FWOS_UPSTREAM_SECRET = (already copied to your clipboard: press Ctrl+V)

    Then open https://$($PublicHosts.Split(',')[0])/login and sign in.
"@ -ForegroundColor White

& "$PSScriptRoot\check.ps1"
