<#
.SYNOPSIS
  One-time setup of Family Wealth OS on this Windows PC (the office server).

.DESCRIPTION
  Installs prerequisites, creates F:\Family Office folders, generates database
  secrets, builds and starts the stack, initialises the vault and applies the
  database schema. Safe to re-run: existing secrets and data are kept.

  Before running: copy the repository into F:\Family Office\app (see SETUP-WINDOWS.md).

.EXAMPLE
  pwsh -ExecutionPolicy Bypass -File "F:\Family Office\app\deploy\windows\install.ps1" -StaticIp <your-static-ip>
#>
param(
    # The office's static public IPv4, registered on every member's SmartAPI app.
    [Parameter(Mandatory)][ipaddress]$StaticIp,
    # Name family devices use to open the portal (must resolve to this PC on the LAN/VPN).
    [string]$Hostname = 'familyoffice.local',
    # Folder that OneDrive already backs up; encrypted nightly backups are copied here.
    [string]$OneDriveBackupDir = (Join-Path ($env:OneDrive ?? "$env:USERPROFILE\OneDrive") 'Family Office Backups')
)
. "$PSScriptRoot\common.ps1"
Assert-Admin

Write-Step 'Checking prerequisites'
if (-not (Test-Path $AppDir)) { throw "Copy the repository into $AppDir first." }
if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
    Write-Warn2 'Docker Desktop not found. Installing with winget...'
    winget install --id Docker.DockerDesktop -e --accept-source-agreements --accept-package-agreements
    Write-Warn2 'Docker Desktop installed. Restart Windows, open Docker Desktop once, enable "Start Docker Desktop when you sign in", then run this script again.'
    exit 0
}
& docker info *> $null
if ($LASTEXITCODE -ne 0) { throw 'Docker is installed but not running. Open Docker Desktop and wait until it says "Engine running".' }
Write-Ok 'Docker is running.'

if (-not (Get-Command tailscale -ErrorAction SilentlyContinue)) {
    Write-Warn2 'Installing Tailscale (VPN for family members outside the office)...'
    winget install --id Tailscale.Tailscale -e --accept-source-agreements --accept-package-agreements
}

Write-Step "Creating folders under $Root"
foreach ($d in @($BackupDir, $LogDir, $OneDriveBackupDir)) { New-Item -ItemType Directory -Force -Path $d | Out-Null }
Protect-Folder $SecretsDir
Write-Ok 'Secrets folder locked to Administrators and SYSTEM.'

Write-Step 'Writing settings (no secrets in this file)'
@(
    "FWOS_HOSTNAME=$Hostname"
    "FWOS_SECRETS_DIR=$($SecretsDir -replace '\\','/')"
    "FWOS_STATIC_IP=$StaticIp"
    "FWOS_ONEDRIVE_BACKUP_DIR=$OneDriveBackupDir"
) | Set-Content -Path $ConfigFile -Encoding utf8
Write-Ok $ConfigFile

Write-Step 'Generating database and backup secrets (kept if they already exist)'
if (-not (Test-Path (Join-Path $SecretsDir 'db_password'))) {
    $pw = [Convert]::ToHexString((New-RandomSecret 24)).ToLower()
    Set-SecretFile 'db_password' $pw
    Set-SecretFile 'database_url' "postgresql://fwos:$pw@postgres:5432/family_wealth_os?schema=public"
}
if (-not (Test-Path (Join-Path $SecretsDir 'backup.key'))) {
    Set-SecretFile 'backup.key' ([Convert]::ToBase64String((New-RandomSecret 32)))
    Write-Warn2 "A backup key was created in $SecretsDir\backup.key. Copy it to a USB drive kept in a safe: without it, backups cannot be restored on another PC."
}
if (-not (Test-Path (Join-Path $SecretsDir 'api_vault_token'))) { Set-SecretFile 'api_vault_token' 'pending' }
if (-not (Test-Path (Join-Path $SecretsDir 'auth_encryption_key'))) {
    # Encrypts each portal user's 2FA seed. Losing it means everyone re-enrols 2FA.
    Set-SecretFile 'auth_encryption_key' ([Convert]::ToBase64String((New-RandomSecret 32)))
}

Write-Step 'Building and starting the database, cache and vault'
Invoke-Compose build
Invoke-Compose up -d postgres redis vault
Start-Sleep -Seconds 5

Write-Step 'Initialising the vault'
& "$PSScriptRoot\init-vault.ps1"

Write-Step 'Applying the database schema and reference data'
Invoke-Compose run --rm migrate
Invoke-Compose run --rm seed

$adminFlag = Join-Path $Root 'admin-created.flag'
if (-not (Test-Path $adminFlag)) {
    Write-Step 'Portal sign-in'
    Write-Warn2 'Create your Family Admin login now (email, name, password). 2FA is set up at first sign-in.'
    Invoke-Compose run --rm create-admin
    Set-Content -Path $adminFlag -Value (Get-Date -Format o)
}

Write-Step 'Starting the backend, portal and HTTPS proxy'
Invoke-Compose up -d api web proxy

Write-Step 'Firewall: HTTPS only from the office network and the VPN'
Get-NetFirewallRule -DisplayName 'Family Wealth OS HTTPS' -ErrorAction SilentlyContinue | Remove-NetFirewallRule
New-NetFirewallRule -DisplayName 'Family Wealth OS HTTPS' -Direction Inbound -Protocol TCP -LocalPort 443 `
    -RemoteAddress @('LocalSubnet', '100.64.0.0/10') -Action Allow -Profile Any | Out-Null
Write-Ok 'Inbound 443 allowed from LAN and Tailscale only. Do not add port forwards on the office router.'

Write-Step 'Nightly encrypted backup at 01:00'
$action  = New-ScheduledTaskAction -Execute 'pwsh.exe' -Argument "-NoProfile -ExecutionPolicy Bypass -File `"$PSScriptRoot\backup.ps1`""
$trigger = New-ScheduledTaskTrigger -Daily -At 1:00am
Register-ScheduledTask -TaskName 'Family Wealth OS Backup' -Action $action -Trigger $trigger -User 'SYSTEM' -RunLevel Highest -Force | Out-Null
Write-Ok 'Scheduled task "Family Wealth OS Backup" registered.'

Write-Step 'Checking everything'
& "$PSScriptRoot\check.ps1"
