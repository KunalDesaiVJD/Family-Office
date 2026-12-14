# Family Wealth OS — office server setup (Windows)

This PC is the server. Everything runs here, in `F:\Family Office`, and every
Angel order leaves from the office's one static IP. Allow about an hour.

## What gets installed

| Part | What it is |
|---|---|
| Docker Desktop | Runs the services below in isolated containers |
| Portal | The Family Wealth OS website |
| Backend | The only part that talks to Angel |
| PostgreSQL | The database (books, orders, reports) |
| Redis | Order queue and Angel session tokens |
| Vault | Encrypted store for logins and keys; locked after every restart |
| Caddy | HTTPS for the portal |
| Tailscale | VPN so family members can use the portal outside the office |

Folders created:

```
F:\Family Office\
  app\        copy of the software (this repository)
  secrets\    database password, backup key, backend vault token (Administrators only)
  backups\    encrypted nightly backups (also copied to your OneDrive folder)
  logs\       backup logs
  fwos.env    settings, no secrets
```

## Before you start

1. **Windows 10/11 Pro or Windows Server**, 16 GB RAM or more, virtualisation enabled in BIOS.
2. **PowerShell 7**: open Command Prompt as Administrator and run
   `winget install --id Microsoft.PowerShell -e`.
3. **BitLocker on drive F:** (Control Panel > BitLocker Drive Encryption). Keep the recovery key in a safe.
4. **Never-sleep power plan**: Settings > System > Power > Screen and sleep > *Never* when plugged in.
5. **The static IP** of the office line. It must be the same IP registered on every family member's SmartAPI app.

## Step 1 — Copy the software

On GitHub, open the repository, switch to the branch you were given, choose
**Code > Download ZIP**, and extract it so that this file is at
`F:\Family Office\app\deploy\windows\SETUP-WINDOWS.md`.

## Step 2 — Install

Open **PowerShell 7 as Administrator** (not the older Windows PowerShell).
First find the office line's public IP, the one registered with Angel:

```powershell
Invoke-RestMethod https://api.ipify.org
```

Then run the installer with that IP in place of `<your-static-ip>`:

```powershell
pwsh -ExecutionPolicy Bypass -File "F:\Family Office\app\deploy\windows\install.ps1" -StaticIp <your-static-ip>
```

- If Docker Desktop is missing, the script installs it and asks you to restart
  Windows. After the restart, open Docker Desktop once, tick **Start Docker
  Desktop when you sign in**, and run the same command again.
- In Docker Desktop > Settings > Resources > Advanced, set **Disk image
  location** to a folder on F: so the database lives on the encrypted drive.
- The script shows **three vault unlock keys once**. Write each on paper and
  give them to three trusted people. Any two unlock the vault after a restart.
  They are not saved anywhere, and if two are lost the vault cannot be opened.
- It creates `secrets\backup.key`. **Copy it to a USB drive kept in a safe.**
  Without it, backups cannot be restored on another PC.
- It asks you for your portal login: email, name and a password of at least
  12 characters with letters and numbers (typed hidden). At your first sign-in
  the portal shows a setup key for Google or Microsoft Authenticator; every
  sign-in after that needs the 6-digit code.
- To add another admin, or reset a forgotten password and 2FA, run
  `docker compose --env-file "F:\Family Office\fwos.env" run --rm create-admin`
  from `F:\Family Office\app\deploy`.

## Step 3 — Point the portal name at this PC

The portal opens at `https://familyoffice.local` (or the `-Hostname` you chose).

- **Office PCs:** add a line to the router's DNS, or to
  `C:\Windows\System32\drivers\etc\hosts` on each PC: `<this PC's LAN IP>  familyoffice.local`.
- **Trust the certificate once per device:** from this PC, copy
  the Caddy root certificate out of the proxy container
  (`docker compose --env-file "F:\Family Office\fwos.env" cp proxy:/data/caddy/pki/authorities/local/root.crt .`
  run inside `F:\Family Office\app\deploy`) and install it on each device as a trusted root.

## Step 4 — VPN for use outside the office

1. Open Tailscale on this PC and sign in with the family's account.
2. Install Tailscale on each family phone and laptop, sign in with the same account.
3. In the Tailscale admin page, use **DNS > Add a nameserver / MagicDNS** so
   `familyoffice.local` resolves to this PC, or open the portal by this PC's Tailscale name.
4. On phones, open the portal in the browser and choose **Add to Home Screen**.

No port forwarding on the office router is needed or allowed.

## Every day

- **After any restart** of this PC, run `start.ps1` as Administrator and enter
  two unlock keys. Until then the portal cannot log anyone in or trade.
- **Backups** run at 01:00 by themselves (Task Scheduler: *Family Wealth OS Backup*).
- **Health check** any time: `check.ps1`. It confirms the vault is unlocked,
  the portal answers, and the outgoing internet IP still matches the IP
  registered with Angel.

## Restore

```powershell
pwsh -File "F:\Family Office\app\deploy\windows\restore.ps1" -BackupFile "F:\Family Office\backups\fwos-20261212-0100.zip.enc"
```

Add `-IncludeVault` to restore the vault as well, then run `start.ps1`.
Test a restore once a month.

## Updating the software

Replace `F:\Family Office\app` with the new version (keep `F:\Family Office\secrets`
and `fwos.env`), then in PowerShell 7 as Administrator:

```powershell
cd "F:\Family Office\app\deploy"
docker compose --env-file "F:\Family Office\fwos.env" build
docker compose --env-file "F:\Family Office\fwos.env" run --rm migrate
docker compose --env-file "F:\Family Office\fwos.env" run --rm seed
pwsh -File ".\windows\start.ps1"
```

## Angel static IP

All family accounts are registered on the office's one static IP, as decided.
On each member's SmartAPI app (smartapi.angelone.in, **New Login**), set the
primary static IP to the office IP. If Angel refuses an account because the IP
is already used by another client, it needs Angel's written family-sharing
request (with 2FA) or a second IP; the server can send that account's orders
from a second IP later without other changes.
