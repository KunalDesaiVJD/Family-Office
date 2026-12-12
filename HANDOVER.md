# Family Wealth OS: handover (12 Dec 2026)

This file carries the full plan state into a new project. It holds no client
codes, credentials or personal documents. Secrets stay in the office-server
vault, as CLAUDE.md requires.

## 1. Plan and approval

- Plan doc: "Family Wealth OS: Angel One trading and reporting plan"
  (https://claude.ai/artifact/GMC6iJ6T8EeagYoS3AWT8J). Kunal approved all of it
  on 12 Dec 2026. Phases 0 to 7.
- CLAUDE.md in this repo has been updated to match the approved plan and is the
  rulebook.

## 2. Decisions made by Kunal

- Angel One SmartAPI for every family account, all segments. Trades are placed
  only through this portal.
- Mutual Funds archived (hidden, schema and data kept). Banking out of scope.
- Own reports (contract notes, P&L, capital gains, charges) built in-house and
  tied to Angel's year-end reports. All Tally entries pass through the software.
- Hosting: everything on Kunal's office PC, which is the server, under
  `F:\Family Office`. It has a static IP and a second internet line (Angel
  secondary IP).
- All 11 accounts are registered on one static IP (no split into groups).
  Still to confirm with Angel that the SEBI family IP-sharing request covers
  relatives outside the immediate family.
- Automatic morning Angel login using API key, MPIN and TOTP seed held only in
  the vault on the office server.
- Configurable control panel for roles, permissions and approvals.
- Tax: F&O, currency and commodity derivatives are business income. Delivery
  and intraday equity are STCG/LTCG.
- Tally runs on an always-on office PC.
- Opening holdings are entered manually before go-live (Angel has no holdings
  export with average cost).
- Corporate actions (bonus, split) only from a Trendlyne data subscription,
  through a weekly rules-based job with an approval pop-up. Not AI.
- Remote use over VPN (Tailscale) or the mobile web app. Every order goes
  through the office server and static IP. No device calls Angel directly.
- Backups to the existing OneDrive (encrypted nightly DB and vault dumps).
- Vercel (familyoffice-ten.vercel.app) shows the screens with sample data only.
  Real data stays on the office PC.
- Must work as an app on Android and iPhone.

## 3. Family accounts (11, on Angel)

Relationships are relative to Vinod, the principal holder. Client codes are
deliberately left out.

| Holder | Relationship |
| --- | --- |
| Vinod Desai | Self |
| Vinod Desai HUF | Self's HUF |
| Ashaben Desai | Spouse |
| Kunal Desai | Son |
| Kunal Desai HUF | Son's HUF |
| Dixita Desai | Daughter-in-law |
| Jiyana Desai | Granddaughter |
| Pransh Desai | Grandson |
| Bhavna Desai | Relative |
| Induben | Relative |
| Rekhaben | Relative |

Angel reports for 1 Apr to about 30 Nov 2026 were reviewed (not committed:
personal documents). Findings that matter for the importers:
- Only Ashaben traded F&O (options).
- Ledgers show Funds Added, Funds Withdrawn and Angel's automatic quarterly
  settlements, plus MTF, pledge charges, buybacks and OFS.
- Corporate actions show only as "AUTO CA" with no type or ratio.
- The cash trade report lumps exchange, SEBI, stamp and GST into "Other Charges".
- One holder's tax P&L uses an older 2-sheet format. Two holders have no trades.
- Some holders' reports stop earlier (mid Oct / early Nov). Kunal said no
  re-download is needed for now.

## 4. Funds register and order status rules

- Every deposit to and withdrawal from Angel is reported in the Funds Register.
- Before every buy, the portal checks Angel's live funds (getRMS). Angel's live
  funds decide; the portal blocks only when Angel lacks funds.
- If the register and Angel differ by more than Rs 1,000, the user is asked to
  report the missing deposit or withdrawal with its date.
- Block message: "Please add funds to Angel. If you have already added them,
  report the deposit in the Funds Register with the date and amount."
- Every order is tracked until executed, rejected or cancelled. A rejection for
  funds shows "trade has not been confirmed due to insufficient funds"; other
  rejections show a clear reason.
- Limit orders only (Angel bans market and IOC for API orders). Respect about
  9 to 10 orders per second. Angel logs out at midnight.

## 5. What is built (PR #1, merged into feature/ui-shell)

- Phase 0: Mutual Funds hidden (feature flag off, routes 404). Control Panel
  screen and rules engine (grants, first-match approval policies, block by
  default, no self-approval). Funds Register screen with funds-check and
  order-outcome logic. Prisma schema with new models (UserCredential,
  UserSession, PermissionGrant, ApprovalPolicy, append-only OrderEvent,
  OpeningPosition, CorporateActionProposal, FundTransfer, hash-chained
  AuditLog) and an initial migration.
- Backend `apps/api`: portal login with scrypt password hashes, TOTP 2FA, 2FA
  seed sealed with AES-256-GCM using a vault-held key, lockout, sessions.
- Phase 1 office-server kit in `deploy/`: Docker Compose (Postgres, Redis,
  Vault, api, web, Caddy), Vault config, and PowerShell scripts in
  `deploy/windows/` (install, init-vault, start, backup, restore, check) with
  `SETUP-WINDOWS.md`. Tested end to end with Docker on Linux. The PowerShell
  scripts have NOT yet been run on Windows.
- Mobile app mode: manifest, icons, iOS web-app settings, safe areas, bottom
  tab bar. Checked on iPhone 14 and Pixel 7 emulation with no horizontal
  overflow.
- Tests: 55 passing (vitest). Lint and build clean.
- Vercel production deploy of the merged PR succeeded (familyoffice-ten).

## 6. Next work, in order

1. Run the Phase 1 kit on the office PC (`deploy/windows/SETUP-WINDOWS.md`).
   Needs a session on that PC.
2. Phase 2 importers for the Angel reports (tax P&L xlsx, ledgers, DP
   holdings, trade reports), handling MTF, buybacks, OFS and quarterly
   settlements.
3. Opening positions entry screen and load.
4. Dhan live market feed: per-second ticks via the DhanHQ live market feed
   websocket, run on the office server. Dhan credentials (in
   `F:\Family Office\Credentials`) go into the vault, never the repo.
   Reference desktop screens from Kunal: holdings table with tiles (Invested,
   Current Value, Overall Gain, Today's Gain; columns Name, Qty, Avg Price, LTP,
   Inv Amt, Current Val, Overall G/L, Day's G/L), per-stock candlestick chart
   with Buy/Sell, OHLC and volume, Orders page (Open Orders, Order History,
   Stock SIP, GTT, Basket Orders, Alerts), Positions page. The references are
   dark; the approved theme is light. Decide with Kunal. Phone screens to come.
5. Later phases per the plan: order worker, own books and reports,
   Trendlyne corporate-action job, Tally voucher posting.

## 7. Open items for Kunal

- Contract notes (including Ashaben's options) not yet shared.
- Phone screens for the Dhan views.
- Dark vs light theme for the Dhan screens.
- Trendlyne API key (to the vault).
- Confirm with Angel the single-IP registration for all 11 accounts.
