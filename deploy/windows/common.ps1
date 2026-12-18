# Shared settings for the Family Wealth OS Windows scripts. Dot-source only.
# Everything (programs, data, secrets, backups, logs) lives under F:\Family Office.
#Requires -Version 7.0
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$script:Root        = 'F:\Family Office'
# Health checks, last-good build and rollback (shared with the watchdog).
. "$PSScriptRoot\fwos-health.ps1"
$script:AppDir      = Join-Path $Root 'app'                  # git checkout of the repository
$script:RuntimeDir  = Join-Path $Root 'runtime'              # Node.js and PostgreSQL programs
$script:NodeDir     = Join-Path $RuntimeDir 'node'
$script:PgDir       = Join-Path $RuntimeDir 'postgresql'
$script:PgBin       = Join-Path $PgDir 'bin'
$script:DataDir     = Join-Path $Root 'data'
$script:PgDataDir   = Join-Path $DataDir 'postgresql'        # the database files
$script:SecretsDir  = Join-Path $Root 'secrets'              # Administrators + SYSTEM only
$script:BackupDir   = Join-Path $Root 'backups'
$script:LogDir      = Join-Path $Root 'logs'
$script:ConfigDir   = Join-Path $Root 'config'
$script:ConfigFile  = Join-Path $ConfigDir 'fwos-settings.env'   # non-secret settings only
$script:TempDir     = Join-Path $Root 'temp'                 # scratch only; emptied after each script
$script:ServerDir   = Join-Path $AppDir '.next\standalone'   # built portal

$script:PgService   = 'FamilyWealthOS-Postgres'
$script:PortalTask  = 'Family Wealth OS Portal'
$script:EngineTask  = 'Family Wealth OS Angel Engine'
$script:BackupTask  = 'Family Wealth OS Backup'
$script:AutoUpdateTask = 'Family Wealth OS Auto Update'
$script:WatchdogTask   = 'Family Wealth OS Watchdog'
$script:WatchdogDir    = Join-Path $ConfigDir 'watchdog'      # Administrators + SYSTEM write, Users read
$script:AutoUpdateDir  = Join-Path $ConfigDir 'auto-update'   # Administrators + SYSTEM write, Users read
$script:InstalledFile  = Join-Path $AutoUpdateDir 'installed-commit.txt'
$script:FailedFile     = Join-Path $AutoUpdateDir 'failed-commit.txt'
$script:PortalPort  = 3000
$script:DbName      = 'family_wealth_os'
$script:DbUser      = 'fwos'

# Run a script body, then delete whatever it left in the temp folder.
function Clear-TempDir {
    if (Test-Path $TempDir) { Get-ChildItem $TempDir -Force | Remove-Item -Recurse -Force -ErrorAction SilentlyContinue }
}

function Write-Step([string]$Text) { Write-Host "`n==> $Text" -ForegroundColor Cyan }
function Write-Ok([string]$Text)   { Write-Host "    $Text" -ForegroundColor Green }
function Write-Warn2([string]$Text){ Write-Host "    $Text" -ForegroundColor Yellow }

function Assert-Admin {
    $id = [Security.Principal.WindowsIdentity]::GetCurrent()
    if (-not ([Security.Principal.WindowsPrincipal]$id).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
        throw 'Run this script from PowerShell 7 opened as Administrator.'
    }
}

function Get-FwosConfig {
    if (-not (Test-Path $ConfigFile)) { throw "Missing $ConfigFile. Run install.ps1 first." }
    $cfg = @{}
    foreach ($line in Get-Content $ConfigFile) {
        if ($line -match '^\s*([A-Z_]+)=(.*)$') { $cfg[$Matches[1]] = $Matches[2] }
    }
    return $cfg
}

# Restrict a folder to Administrators and SYSTEM (no inheritance).
function Protect-Folder([string]$Path) {
    New-Item -ItemType Directory -Force -Path $Path | Out-Null
    & icacls $Path /inheritance:r /grant:r '*S-1-5-32-544:(OI)(CI)F' '*S-1-5-18:(OI)(CI)F' | Out-Null
}

function New-RandomSecret([int]$Bytes = 32) {
    $b = [byte[]]::new($Bytes)
    [Security.Cryptography.RandomNumberGenerator]::Fill($b)
    return $b
}

function New-HexSecret([int]$Bytes = 32) { [Convert]::ToHexString((New-RandomSecret $Bytes)).ToLower() }

# Write a secret file without a trailing newline.
function Set-SecretFile([string]$Name, [string]$Value) {
    [IO.File]::WriteAllText((Join-Path $SecretsDir $Name), $Value)
}
function Get-SecretFile([string]$Name) {
    (Get-Content (Join-Path $SecretsDir $Name) -Raw).Trim()
}

# Put the portable Node.js and PostgreSQL tools first on PATH for this session.
function Use-Runtime {
    $env:Path = "$NodeDir;$PgBin;$env:Path"
}

# Environment the portal, migrations and admin script need. Secrets are read
# from files at run time and exist only in this process's memory.
function Set-PortalEnv {
    $cfg = Get-FwosConfig
    $env:DATABASE_URL        = Get-SecretFile 'database_url'
    $env:AUTH_ENCRYPTION_KEY = Get-SecretFile 'auth_encryption_key'
    $env:FWOS_PROXY_SECRET   = Get-SecretFile 'proxy_secret'
    $env:FWOS_TENANT_SLUG    = $FwosTenantSlug
    $env:FWOS_PUBLIC_HOSTS   = $cfg.FWOS_PUBLIC_HOSTS
    # Shown on the Angel API details page (not a secret).
    $env:FWOS_STATIC_IP      = $cfg.FWOS_STATIC_IP
}

# Run a command from the app folder and fail loudly on a non-zero exit.
# Every step has a time limit (18 Dec 2026 outage): on the office PC `npm ci`
# can stall for hours while extracting packages, and the update task was then
# killed at its own 2-hour limit before its finally block restarted the portal.
# A step that runs past its limit is killed with its whole process tree and the
# update fails cleanly, so the portal is always started again.
function Invoke-InApp([string]$Exe, [string[]]$Arguments, [int]$TimeoutMinutes = 20) {
    $p = Start-Process -FilePath $Exe -ArgumentList $Arguments -WorkingDirectory $AppDir -NoNewWindow -PassThru
    $null = $p.Handle   # keeps the exit code readable after the process ends
    if (-not $p.WaitForExit($TimeoutMinutes * 60 * 1000)) {
        & taskkill.exe /F /T /PID $p.Id 2>&1 | Out-Null
        throw "$Exe $($Arguments -join ' ') did not finish within $TimeoutMinutes minutes; stopped it."
    }
    $p.WaitForExit()
    if ($p.ExitCode -ne 0) { throw "$Exe $($Arguments -join ' ') failed ($($p.ExitCode))." }
}

# Install dependencies (the Angel engine runs from app\node_modules, the portal
# does not), so this runs while the portal keeps serving the current build.
function Install-AppPackages {
    Use-Runtime
    Invoke-InApp 'npm.cmd' @('ci', '--no-audit', '--no-fund') 25
}

# Apply the schema and reference data, and build the portal. The portal must be
# stopped first: the build rewrites .next\standalone, which the portal runs from.
function Build-Portal {
    Use-Runtime
    Set-PortalEnv
    Invoke-InApp 'npx.cmd' @('prisma', 'migrate', 'deploy') 10
    Invoke-InApp 'npx.cmd' @('prisma', 'db', 'seed') 10
    $env:BUILD_STANDALONE = '1'
    Invoke-InApp 'npm.cmd' @('run', 'build') 25
    Remove-Item Env:BUILD_STANDALONE
    # The standalone server needs the static assets copied next to it.
    foreach ($pair in @(@('.next\static', '.next\static'), @('public', 'public'))) {
        $dest = Join-Path $ServerDir $pair[1]
        if (Test-Path $dest) { Remove-Item $dest -Recurse -Force }
        Copy-Item (Join-Path $AppDir $pair[0]) $dest -Recurse -Force
    }
}

# Stop a task and its Node.js process (the task's child may outlive it).
function Stop-NodeTask([string]$TaskName, [string]$CommandMatch) {
    # A process that exits between the lookup and the stop is not an error
    # (15 Dec: that race stopped an update before the portal restarted).
    Stop-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
    Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" |
        Where-Object { $_.CommandLine -like $CommandMatch -and $_.ExecutablePath -like "$NodeDir*" } |
        ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
}
function Stop-Portal { Stop-NodeTask $PortalTask '*server.js*' }

# STANDING RULE (Kunal, 16 Dec 2026): this PC (DESKTOP-SUPTGHH) is never
# restarted without his written approval for that restart. No script here may
# restart, shut down or log off Windows, and none may answer a pending restart
# (Windows Update, an installer). tests/deployNoReboot.test.ts enforces it.
# When Windows says a restart is pending, the scripts only log it and carry on.
function Test-PendingReboot {
    $keys = @(
        'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Component Based Servicing\RebootPending',
        'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\WindowsUpdate\Auto Update\RebootRequired'
    )
    foreach ($k in $keys) { if (Test-Path $k) { return $true } }
    $sm = Get-ItemProperty 'HKLM:\SYSTEM\CurrentControlSet\Control\Session Manager' -Name PendingFileRenameOperations -ErrorAction SilentlyContinue
    return [bool]($sm -and $sm.PendingFileRenameOperations)
}
function Get-RebootSkippedNote {
    'Windows reports a pending restart. Not restarting: the PC is restarted only with Kunal''s written approval. Portal and Angel engine were restarted instead.'
}

# Windows Update keeps downloading and installing updates, but never restarts
# the PC by itself (Kunal, 16 Dec 2026). A restart waits for his written
# approval. Best effort: each step logs what it did, nothing here can fail an
# update. Policies under HKLM\SOFTWARE\Policies are ignored by Home editions.
function Set-NoAutoRestartPolicy {
    $notes = @()
    try {
        $edition = (Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion' -ErrorAction Stop).EditionID
        $notes += "Windows edition $edition"
        $wu = 'HKLM:\SOFTWARE\Policies\Microsoft\Windows\WindowsUpdate'
        $au = Join-Path $wu 'AU'
        New-Item -Path $au -Force | Out-Null
        # Download and install automatically (option 4, every day at 18:00, after market close).
        Set-ItemProperty $au NoAutoUpdate 0 -Type DWord
        Set-ItemProperty $au AUOptions 4 -Type DWord
        Set-ItemProperty $au ScheduledInstallDay 0 -Type DWord
        Set-ItemProperty $au ScheduledInstallTime 18 -Type DWord
        # Never restart on its own while a user is signed in, and never wake the PC to do it.
        Set-ItemProperty $au NoAutoRebootWithLoggedOnUsers 1 -Type DWord
        Set-ItemProperty $au AUPowerManagement 0 -Type DWord
        # Widest active hours Windows allows (18 h, 06:00-24:00): no restart inside them.
        Set-ItemProperty $wu SetActiveHours 1 -Type DWord
        Set-ItemProperty $wu ActiveHoursStart 6 -Type DWord
        Set-ItemProperty $wu ActiveHoursEnd 0 -Type DWord
        $notes += 'Windows Update policy set: install automatically, no automatic restart'
    } catch { $notes += "Windows Update policy not set: $($_.Exception.Message)" }
    # The Update Orchestrator's own restart tasks: switch them off where Windows lets SYSTEM.
    foreach ($name in 'Reboot', 'Reboot_AC', 'Reboot_Battery') {
        $t = Get-ScheduledTask -TaskPath '\Microsoft\Windows\UpdateOrchestrator\' -TaskName $name -ErrorAction SilentlyContinue
        if (-not $t) { continue }
        if ($t.State -eq 'Disabled') { $notes += "UpdateOrchestrator\$name already off"; continue }
        try { Disable-ScheduledTask -InputObject $t -ErrorAction Stop | Out-Null; $notes += "UpdateOrchestrator\$name switched off" }
        catch { $notes += "UpdateOrchestrator\$name left on (Windows protects it)" }
    }
    return $notes
}

# The commit the running build was made from (the auto-update compares it with GitHub).
function Save-InstalledCommit {
    New-Item -ItemType Directory -Force -Path $AutoUpdateDir | Out-Null
    $head = (& git -C $AppDir rev-parse HEAD).Trim()
    Set-Content -Path $InstalledFile -Value $head -Encoding ascii
    if (Test-Path $FailedFile) { Remove-Item $FailedFile -Force }
}

# Unattended updates: every 5 minutes as SYSTEM (auto-update.ps1 skips market
# hours and does nothing without a new commit). The script runs from a copy in
# config\auto-update, which only Administrators and SYSTEM can change.
function Register-AutoUpdateTask {
    New-Item -ItemType Directory -Force -Path $AutoUpdateDir | Out-Null
    & icacls $AutoUpdateDir /inheritance:r /grant:r '*S-1-5-32-544:(OI)(CI)F' '*S-1-5-18:(OI)(CI)F' '*S-1-5-32-545:(OI)(CI)RX' | Out-Null
    $copy = Join-Path $AutoUpdateDir 'auto-update.ps1'
    Copy-Item (Join-Path $PSScriptRoot 'auto-update.ps1') $copy -Force
    $action   = New-ScheduledTaskAction -Execute (Get-PwshPath) -WorkingDirectory $AutoUpdateDir `
        -Argument "-NoProfile -NonInteractive -ExecutionPolicy Bypass -File `"$copy`""
    $trigger  = New-ScheduledTaskTrigger -Once -At (Get-Date).Date.AddMinutes(5) -RepetitionInterval (New-TimeSpan -Minutes 5)
    $settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
        -ExecutionTimeLimit (New-TimeSpan -Hours 2) -MultipleInstances IgnoreNew
    Register-ScheduledTask -TaskName $AutoUpdateTask -Action $action -Trigger $trigger -Settings $settings -User 'SYSTEM' -RunLevel Highest -Force `
        -Description 'Every 5 min: installs new commits (update.ps1), restarting only the portal and Angel engine. Skips weekdays 08:45-16:00 IST. Never restarts Windows.' | Out-Null
}
# Self-healing watchdog: every minute as SYSTEM, from a protected copy in
# config\watchdog. Restarts a failing portal, rolls back a broken build, starts
# a stopped engine or database, turns the Funnel back on. Never restarts Windows.
function Register-WatchdogTask {
    New-Item -ItemType Directory -Force -Path $WatchdogDir | Out-Null
    & icacls $WatchdogDir /inheritance:r /grant:r '*S-1-5-32-544:(OI)(CI)F' '*S-1-5-18:(OI)(CI)F' '*S-1-5-32-545:(OI)(CI)RX' | Out-Null
    foreach ($f in 'watchdog.ps1', 'fwos-health.ps1') { Copy-Item (Join-Path $PSScriptRoot $f) (Join-Path $WatchdogDir $f) -Force }
    $copy = Join-Path $WatchdogDir 'watchdog.ps1'
    $action   = New-ScheduledTaskAction -Execute (Get-PwshPath) -WorkingDirectory $WatchdogDir `
        -Argument "-NoProfile -NonInteractive -ExecutionPolicy Bypass -File `"$copy`""
    $trigger  = New-ScheduledTaskTrigger -Once -At (Get-Date).Date -RepetitionInterval (New-TimeSpan -Minutes 1)
    $settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
        -ExecutionTimeLimit (New-TimeSpan -Minutes 15) -MultipleInstances IgnoreNew
    Register-ScheduledTask -TaskName $WatchdogTask -Action $action -Trigger $trigger -Settings $settings -User 'SYSTEM' -RunLevel Highest -Force `
        -Description 'Every minute: checks the portal, database, Angel engine and public site; restarts the portal or rolls back a broken build. Never restarts Windows.' | Out-Null
}

function Stop-Engine { Stop-NodeTask $EngineTask '*engine*main.ts*' }

# The background tasks run as SYSTEM, which cannot use a per-user or Microsoft
# Store copy of PowerShell 7. Use (and if needed install) the all-users copy.
function Get-PwshPath {
    $machine = Join-Path $env:ProgramFiles 'PowerShell\7\pwsh.exe'
    if (Test-Path $machine) { return $machine }
    Write-Warn2 'Installing PowerShell 7 for all users (from GitHub; the background tasks need it).'
    # winget may pick the Store (MSIX) package, which SYSTEM cannot run, and recent
    # releases ship no MSI, so install the signed x64 zip into Program Files.
    $rel   = Invoke-RestMethod -Uri 'https://api.github.com/repos/PowerShell/PowerShell/releases/latest' -Headers @{ 'User-Agent' = 'fwos-install' }
    $zip   = $rel.assets | Where-Object { $_.name -match '^PowerShell-[\d.]+-win-x64\.zip$' } | Select-Object -First 1
    $sums  = $rel.assets | Where-Object { $_.name -eq 'hashes.sha256' } | Select-Object -First 1
    if (-not $zip -or -not $sums) { throw 'Could not find the PowerShell 7 x64 zip and its hashes in the latest GitHub release.' }
    New-Item -ItemType Directory -Force -Path $TempDir | Out-Null
    $zipFile = Join-Path $TempDir 'fwos-powershell-x64.zip'
    $unpack  = Join-Path $TempDir 'fwos-powershell-x64'
    try {
        Invoke-WebRequest -Uri $zip.browser_download_url -OutFile $zipFile
        $hashes = (Invoke-WebRequest -Uri $sums.browser_download_url).Content
        $line = ($hashes -split "`n") | Where-Object { $_ -match [regex]::Escape($zip.name) } | Select-Object -First 1
        if (-not $line -or ($line -split '\s+')[0].ToUpper() -ne (Get-FileHash $zipFile -Algorithm SHA256).Hash) {
            throw 'PowerShell zip checksum does not match the release hashes. Not installing.'
        }
        Expand-Archive -Path $zipFile -DestinationPath $unpack -Force
        $sig = Get-AuthenticodeSignature (Join-Path $unpack 'pwsh.exe')
        if ($sig.Status -ne 'Valid' -or $sig.SignerCertificate.Subject -notmatch 'O=Microsoft Corporation') { throw 'pwsh.exe is not signed by Microsoft. Not installing.' }
        $target = Split-Path $machine
        New-Item -ItemType Directory -Force -Path $target | Out-Null
        Copy-Item (Join-Path $unpack '*') $target -Recurse -Force
        $machinePath = [Environment]::GetEnvironmentVariable('Path', 'Machine')
        if (($machinePath -split ';') -notcontains $target) {
            [Environment]::SetEnvironmentVariable('Path', "$machinePath;$target", 'Machine')
        }
    } finally {
        Remove-Item $zipFile -Force -ErrorAction SilentlyContinue
        Remove-Item $unpack -Recurse -Force -ErrorAction SilentlyContinue
    }
    if (-not (Test-Path $machine)) {
        throw "PowerShell 7 is still not at $machine. Install it from https://aka.ms/powershell-release?tag=stable and re-run."
    }
    Write-Ok "Installed $($zip.name) to $target."
    return $machine
}

function New-FwosTaskAction([string]$Script) {
    New-ScheduledTaskAction -Execute (Get-PwshPath) -WorkingDirectory $PSScriptRoot `
        -Argument "-NoProfile -NonInteractive -ExecutionPolicy Bypass -File `"$PSScriptRoot\$Script`""
}

# Register a task that starts at boot as SYSTEM and restarts if it stops.
function Register-BootTask([string]$TaskName, [string]$Script) {
    $trigger  = New-ScheduledTaskTrigger -AtStartup
    $settings = New-ScheduledTaskSettingsSet -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit ([TimeSpan]::Zero) -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -MultipleInstances IgnoreNew
    Register-ScheduledTask -TaskName $TaskName -Action (New-FwosTaskAction $Script) -Trigger $trigger -Settings $settings -User 'SYSTEM' -RunLevel Highest -Force | Out-Null
}

function Register-BackupTask {
    $trigger = New-ScheduledTaskTrigger -Daily -At 1:00am
    Register-ScheduledTask -TaskName $BackupTask -Action (New-FwosTaskAction 'backup.ps1') -Trigger $trigger -User 'SYSTEM' -RunLevel Highest -Force | Out-Null
}

# Start both background tasks and wait (up to 60 s) for the portal to answer.
function Start-FwosTasks {
    Start-ScheduledTask -TaskName $PortalTask
    Start-ScheduledTask -TaskName $EngineTask
    $headers = @{ 'x-fwos-proxy-secret' = (Get-SecretFile 'proxy_secret') }
    for ($i = 0; $i -lt 30; $i++) {
        try { Invoke-WebRequest -Uri "http://127.0.0.1:$PortalPort/login" -Headers $headers -TimeoutSec 5 | Out-Null; return $true }
        catch { Start-Sleep -Seconds 2 }
    }
    return $false
}

# First lines of every background script: log that it started, and log any
# error before exiting, so a failed start is never silent.
function Write-TaskLog([string]$Log, [string]$Text) {
    New-Item -ItemType Directory -Force -Path $LogDir | Out-Null
    Add-Content -Path $Log -Value ("{0} {1}" -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $Text)
}
