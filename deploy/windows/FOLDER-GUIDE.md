# F:\Family Office: folder guide

Every file for Family Wealth OS lives here, in these folders only.

| Folder | What goes in it | Who changes it |
| --- | --- | --- |
| `app\` | The program code (a git copy of the repository). | `update.ps1` only |
| `runtime\node\`, `runtime\postgresql\` | Node.js and PostgreSQL programs. | `install.ps1` only |
| `data\postgresql\` | The database files. Never edit or copy these by hand; use backups. | PostgreSQL |
| `data\documents\` | Files uploaded to the Document Vault, encrypted (AES-256-GCM, key derived from the 2FA key). Unreadable without the portal. Zipped nightly into `backups\` by `backup.ps1`. | the portal |
| `secrets\` | Database password, 2FA key, Vercel link key, backup key, and the encrypted Angel vault (`angel-vault.json`, `angel-vault-master.key`). Administrators only. | `install.ps1`, `angel-vault.ps1` |
| `config\` | Non-secret settings (`fwos-settings.env`) and setup markers. | `install.ps1` only |
| `config\fwos-tally-sync.json` | First-run link of each Tally company to its Angel account: ledger names, first date to post and the Angel symbol to Tally stock item map. Read once; after that the settings live in the portal (Tally Sync). | Claude / admin |
| `config\auto-update\` | Protected copy of `auto-update.ps1` (run every 5 min as SYSTEM), `installed-commit.txt` (commit of the running build) and `failed-commit.txt` (a commit whose update failed; not retried). | `update.ps1` only |
| `config\watchdog\` | Protected copy of `watchdog.ps1` and `fwos-health.ps1` (run every minute as SYSTEM), `fwos-watchdog-state.json` (failure counts), `fwos-watchdog-status.json` (last check). To pause it during manual work, put a time (`yyyy-MM-dd HH:mm`) in `pause-until.txt`. | `update.ps1`, the watchdog |
| `releases\fwos-portal-last-good\` | Copy of the last portal build that passed the health check, and `releases\fwos-portal-last-good-commit.txt` (its commit). A broken update or a broken portal is rolled back to it. | `update.ps1`, the watchdog |
| `backups\` | Encrypted nightly database backups (30 days kept) and Document Vault zips (7 days kept). | `backup.ps1` |
| `logs\` | Portal, Angel engine, watchdog, update, backup and Tally sync logs. | the scripts |
| `Reports\Tally Reconciliation\` | Tally against Angel reconciliation files. | Claude |
| `temp\` | Scratch files while a script runs. Emptied when the work is over. | the scripts |
| `Credentials\` | Your own Angel API files. The scripts never read or change it. | you |
| `Angel Reports\ANGEL\<MEMBER NAME>\` | Angel statements as downloaded: combined ledger (PDF), date-wise trade report (PDF), client tax P&L (xlsx). The Angel engine imports anything new every two minutes. | you |
| `Contract Notes\CONTRACT NOTE\<MEMBER NAME>\` | Angel contract note zips (or PDFs), plus `PASSWORD.txt` holding the PDF password for that member. Imported every two minutes. | you |

Nothing else should be saved in the top folder apart from this `README.md`.

Updates install themselves: every merge to `feature/ui-shell` is picked up by
the "Family Wealth OS Auto Update" task outside market hours (it skips
weekdays 08:45-16:00 IST). It restarts only the portal and Angel engine tasks,
never Windows. Standing rule (Kunal, 16 Dec 2026): the PC is restarted only with
his written approval for that restart. If Windows says a restart is pending, the
updater writes that in its log and does not restart.

The portal repairs itself: the "Family Wealth OS Watchdog" task checks the
portal, database, Angel engine and public site every minute. It restarts a
failing portal, rolls back to the last good build when restarts do not help,
starts a stopped database or engine, and turns the Tailscale Funnel back on.
Every update keeps the running build first and switches to the new one only
when it passes the health check. Status and every repair show in Admin
Settings > Portal health. It never restarts Windows.

Statements keep Angel's own file names (for example
`SMIR-K57677-combined-ledger-12052026_110529.pdf`): the importer reads the
client code and period from inside each file, so any name works, and saving a
newer download of the same statement simply replaces the older figures for
that period. Holding reports are skipped (live holdings come from Angel).

## File names

All names are lowercase, words joined with hyphens, starting with `fwos-`, and
dates written as `yyyymmdd` or `yyyymmdd-hhmm` (24-hour, India time):

| Kind | Pattern | Example |
| --- | --- | --- |
| Database backup | `fwos-db-yyyymmdd-hhmm.dump.enc` | `fwos-db-20261215-0100.dump.enc` |
| Document Vault backup | `fwos-docs-yyyymmdd-hhmm.zip` | `fwos-docs-20261215-0100.zip` |
| Backup log | `fwos-backup-yyyymmdd-hhmm.log` | `fwos-backup-20261215-0100.log` |
| Portal log | `fwos-portal-yyyymmdd.log` | `fwos-portal-20261215.log` |
| Angel engine log | `fwos-engine-yyyymmdd.log` | `fwos-engine-20261215.log` |
| Watchdog log | `fwos-watchdog-yyyymmdd.log` | `fwos-watchdog-20261217.log` |
| Tally reconciliation | `fwos-tally-recon-<client code>-yyyymmdd.csv` | `fwos-tally-recon-d45470-20261214.csv` |
| Restore scratch | `fwos-restore-yyyymmdd-hhmm.dump` (in `temp\`, deleted after) | |
