<#
.SYNOPSIS
  Create the Family Admin portal login, or reset its password (and 2FA).
  install.ps1 runs this once; run it again any time on its own.

.EXAMPLE
  pwsh -ExecutionPolicy Bypass -File "F:\Family Office\app\deploy\windows\create-admin.ps1"
#>
. "$PSScriptRoot\common.ps1"
Assert-Admin
Use-Runtime
Set-PortalEnv

Write-Step 'Family Admin login'
Write-Host '    Enter your email, full name and a password (at least 12 characters, letters and numbers).'
Write-Host '    The password shows as * while you type. Using the same email again resets the password and 2FA.'
Invoke-InApp 'npm.cmd' @('run', '--silent', 'admin:create') 60
New-Item -ItemType Directory -Force -Path $ConfigDir | Out-Null
Set-Content -Path (Join-Path $ConfigDir 'admin-created.flag') -Value (Get-Date -Format o)
Write-Ok 'Done. Sign in at the family website; 2FA is set up at your first sign-in.'
