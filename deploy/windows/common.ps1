# Shared settings for the Family Wealth OS Windows scripts. Dot-source only.
#Requires -Version 7.0
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$script:Root        = 'F:\Family Office'
$script:AppDir      = Join-Path $Root 'app'                 # repository copy
$script:DeployDir   = Join-Path $AppDir 'deploy'
$script:SecretsDir  = Join-Path $Root 'secrets'             # Administrators + SYSTEM only
$script:BackupDir   = Join-Path $Root 'backups'
$script:LogDir      = Join-Path $Root 'logs'
$script:ConfigFile  = Join-Path $Root 'fwos.env'            # non-secret settings only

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

# docker compose with the project's env file, run from the deploy folder.
function Invoke-Compose {
    param([Parameter(ValueFromRemainingArguments)][string[]]$Rest)
    Push-Location $DeployDir
    try {
        & docker compose --env-file $ConfigFile @Rest
        if ($LASTEXITCODE -ne 0) { throw "docker compose $($Rest -join ' ') failed ($LASTEXITCODE)." }
    } finally { Pop-Location }
}

function Invoke-Vault {
    param([Parameter(ValueFromRemainingArguments)][string[]]$Rest)
    Push-Location $DeployDir
    try {
        $out = & docker compose --env-file $ConfigFile exec -T vault vault @Rest
        if ($LASTEXITCODE -ne 0) { throw "vault $($Rest[0]) failed ($LASTEXITCODE)." }
        return $out
    } finally { Pop-Location }
}

function Get-VaultStatus {
    Push-Location $DeployDir
    try {
        $json = & docker compose --env-file $ConfigFile exec -T vault vault status -format=json 2>$null
        return ($json | Out-String | ConvertFrom-Json)
    } finally { Pop-Location }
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

# Write a secret file without a trailing newline.
function Set-SecretFile([string]$Name, [string]$Value) {
    [IO.File]::WriteAllText((Join-Path $SecretsDir $Name), $Value)
}
