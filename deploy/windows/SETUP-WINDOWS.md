# Family Wealth OS on the office PC (Windows, no Docker)

The database and every file stay on this PC under `F:\Family Office`. Family
members open **https://familyoffice-ten.vercel.app** from anywhere. The Vercel
site holds no data: it passes each request through a secure Tailscale Funnel
link to the portal on this PC, which refuses anything that doesn't come through
the Vercel site. Sign-in needs your password and a 2FA code.

Angel One is only ever called from this PC, so orders always leave from its
static IP. See `FOLDER-GUIDE.md` for the folder layout and file names.

## What you need

- Windows 10/11 on this PC with drive F:, and internet.
- PowerShell 7: `winget install --id Microsoft.PowerShell -e`
- The repository in `F:\Family Office\app` (already there).
- The office line's public IP. In PowerShell: `Invoke-RestMethod https://api.ipify.org`

No Docker and no WSL are needed. If Docker Desktop is installed, you can
uninstall it from Settings > Apps.

## One-time setup

Open **PowerShell 7 as Administrator** and run:

```powershell
pwsh -ExecutionPolicy Bypass -File "F:\Family Office\app\deploy\windows\install.ps1" -StaticIp <your-static-ip>
```

It takes 10 to 15 minutes. Along the way it will:

1. Download Node.js into `runtime\node` and install PostgreSQL into
   `runtime\postgresql` (data in `data\postgresql`, reachable from this PC only).
2. Build the portal and ask you for your admin email, name and password.
3. Install Tailscale if needed and ask you to sign in, then switch on Funnel.
   If it shows a link to enable Funnel, open it and click Enable.
4. Print two values and copy the second one to your clipboard.

Then, in Vercel, open the project for familyoffice-ten.vercel.app, go to
**Settings > Environment Variables**, add these for **Production**, and redeploy:

| Name | Value |
| --- | --- |
| `FWOS_UPSTREAM_ORIGIN` | the `https://….ts.net` address the script printed |
| `FWOS_UPSTREAM_SECRET` | paste from the clipboard |

Open https://familyoffice-ten.vercel.app/login, sign in, and scan the QR code
with your authenticator app to set up 2FA.

## Angel accounts

For each family Angel account, run this once and type (or paste) the client
code, SmartAPI key, MPIN and TOTP seed from your own files. They are encrypted
and only this PC can open them:

```powershell
pwsh -ExecutionPolicy Bypass -File "F:\Family Office\app\deploy\windows\angel-vault.ps1"
```

`-Action list` shows the linked accounts and their last sync; `-Action remove`
takes one out. The Angel engine logs in within a minute and the account's
funds and holdings appear in Broker Hub.

Trading: open Broker Hub > Trade. Live trading starts **off**; switch it on
there when you are ready. Orders go to Angel only from this PC.

## Restarting the PC

The PC is restarted only with Kunal's written approval for that restart
(standing rule, 16 Dec 2026). No script restarts it: updates restart only the
portal and the Angel engine, and a pending Windows restart is only logged.
Each update also sets Windows Update to install updates automatically (daily
at 18:00) without restarting the PC by itself; the restart waits for Kunal.

## After a restart

Nothing to do. PostgreSQL, the portal, the Angel engine and Tailscale start on their own. To
check everything, run `deploy\windows\check.ps1`.

If the check says the portal or the Angel engine is not running, run:

```powershell
pwsh -ExecutionPolicy Bypass -File "F:\Family Office\app\deploy\windows\restart.ps1"
```

It re-registers both tasks with the all-users PowerShell 7 (installing it if
needed, because the tasks run as SYSTEM), restarts them and shows each task's
last result and log lines. Logs are in `F:\Family Office\logs`
(`fwos-portal-yyyymmdd.log`, `fwos-engine-yyyymmdd.log`).

## Changing the Vercel link key

If the key in FWOS_UPSTREAM_SECRET may have been seen by anyone, replace it:

```powershell
pwsh -ExecutionPolicy Bypass -File "F:\Family Office\app\deploy\windows\rotate-proxy-secret.ps1"
```

It makes a new key, restarts the portal and copies the key to the clipboard.
Paste it into FWOS_UPSTREAM_SECRET in Vercel and redeploy.

## Updating

```powershell
pwsh -ExecutionPolicy Bypass -File "F:\Family Office\app\deploy\windows\update.ps1"
```

## Backups

Every night at 01:00 the database is backed up, encrypted, into `backups\` and
copied to your OneDrive folder. Keep a copy of `secrets\backup.key` on a USB
drive in a safe. To restore:

```powershell
pwsh -ExecutionPolicy Bypass -File "F:\Family Office\app\deploy\windows\restore.ps1" -BackupFile "F:\Family Office\backups\fwos-db-20261215-0100.dump.enc"
```

## Admin login, password reset or lost 2FA

```powershell
pwsh -ExecutionPolicy Bypass -File "F:\Family Office\app\deploy\windows\create-admin.ps1"
```

Enter the same email to reset the password; 2FA is set up again at the next sign-in.
