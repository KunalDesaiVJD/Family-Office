# Shared settings for the Family Wealth OS Windows scripts. Dot-source only.
# Everything (programs, data, secrets, backups, logs) lives under F:\Family Office.
#Requires -Version 7.0
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$script:Root        = 'F:\Family Office'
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
    $env:FWOS_TENANT_SLUG    = 'vj-desai-family'
    $env:FWOS_PUBLIC_HOSTS   = $cfg.FWOS_PUBLIC_HOSTS
}

# Run a command from the app folder and fail loudly on a non-zero exit.
function Invoke-InApp([string]$Exe, [string[]]$Arguments) {
    Push-Location $AppDir
    try {
        & $Exe @Arguments
        if ($LASTEXITCODE -ne 0) { throw "$Exe $($Arguments -join ' ') failed ($LASTEXITCODE)." }
    } finally { Pop-Location }
}

# Install dependencies, apply the schema and reference data, and build the portal.
function Build-Portal {
    Use-Runtime
    Set-PortalEnv
    Invoke-InApp 'npm.cmd' @('ci', '--no-audit', '--no-fund')
    Invoke-InApp 'npx.cmd' @('prisma', 'migrate', 'deploy')
    Invoke-InApp 'npx.cmd' @('prisma', 'db', 'seed')
    $env:BUILD_STANDALONE = '1'
    Invoke-InApp 'npm.cmd' @('run', 'build')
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
    Stop-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
    Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" |
        Where-Object { $_.CommandLine -like $CommandMatch -and $_.ExecutablePath -like "$NodeDir*" } |
        ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
}
function Stop-Portal { Stop-NodeTask $PortalTask '*server.js*' }
function Stop-Engine { Stop-NodeTask $EngineTask '*engine*main.ts*' }

# Register a task that starts at boot as SYSTEM and restarts if it stops.
function Register-BootTask([string]$TaskName, [string]$Script) {
    $action   = New-ScheduledTaskAction -Execute 'pwsh.exe' -Argument "-NoProfile -ExecutionPolicy Bypass -File `"$PSScriptRoot\$Script`""
    $trigger  = New-ScheduledTaskTrigger -AtStartup
    $settings = New-ScheduledTaskSettingsSet -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit ([TimeSpan]::Zero) -StartWhenAvailable
    Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Settings $settings -User 'SYSTEM' -RunLevel Highest -Force | Out-Null
}
