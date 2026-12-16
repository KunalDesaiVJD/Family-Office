# Family Wealth OS - Claude Code Instructions

## Project Objective

We are building Family Wealth OS, a private family wealth dashboard that must be architected as a future SaaS product.

The first version is for one family only, but all code, data structures, routes, components and naming must remain SaaS-ready.

This product consolidates:
- Demat accounts
- Broker balances (Angel funds / RMS)
- Angel One trading for every family account (all segments), placed only
  through this portal via the office server
- Tally balances
- Insurance policies
- Documents
- Tax reports (FIFO capital gains)
- Investment reconciliation
- Own books and reports (contract notes, P&L, capital gains, charges) tied
  to Angel's reports at year end
- Tally vouchers generated and posted only through this software
- Corporate actions (bonus, split) from a Trendlyne data subscription, applied
  after user approval

## Out of Scope (current version)

The following are **not part of the current V J Desai Family version** and must
not be built, navigated to, or shown anywhere in the UI, dashboard, routes, mock
data or feature flags:

- **Bank Balance module** — no bank accounts, no bank balances, no bank
  statements, no Account Aggregator, no bank reconciliation, no BankConnector.
  Broker cash from Angel funds / RMS is allowed; a bank balance is not.
- **AI Desk module** — no AI desk, AI assistant, AI summary, AI insight, AI
  exception explanation, AI task list or LLM/prompt scaffolding.

Both may return as optional future modules, but they must stay absent from the
current product.

**Mutual Funds is archived.** Its screens are hidden (feature flag
`mutualFunds` off, routes return 404, no nav entry), but the schema, types and
mock data stay dormant so it can return. Do not build new Mutual Funds features.

Corporate-action tracking is a rules-based scheduled job, not an AI agent.

## Current Build Scope

The approved plan is "Family Wealth OS: Angel One trading and reporting plan"
(Claude Doc, approved 12 Dec 2026), built in phases 0 to 7.

Hosting (Kunal, 14 Dec 2026): all data and programs live on the office PC
under F:\Family Office, as native Windows services (no Docker): PostgreSQL,
the portal (127.0.0.1 only) and, later, the Angel engine. Users open
familyoffice-ten.vercel.app; the Vercel deployment holds no data and proxies
every request (middleware, FWOS_UPSTREAM_ORIGIN + secret header) through a
Tailscale Funnel to the PC. Angel One is called only from the PC's static IP.
Folder layout and file names: deploy/windows/FOLDER-GUIDE.md; temp files only
in F:\Family Office\temp, deleted after use.

Office PC restarts (Kunal, 16 Dec 2026, standing rule): the office PC
(DESKTOP-SUPTGHH) is never restarted without Kunal's written approval for that
specific restart. This covers the Family Wealth OS updater (auto-update.ps1,
update.ps1 and every other script) and any Claude session: no Windows restart,
shutdown or log-off at night or at any other time, and no reboot used as an
install route. Updates restart only the portal and Angel engine; a pending
Windows restart is only logged. tests/deployNoReboot.test.ts enforces this.
Windows Update still downloads and installs updates but is set (by update.ps1,
Set-NoAutoRestartPolicy) never to restart the PC by itself.

Rules:
- Broker API calls happen only in the backend (`apps/api`), never the browser.
- Every order passes pre-trade checks and the control-panel approval rules,
  and is written to an append-only order event log and the audit log.
- Limit orders only (no market or IOC orders); respect Angel's order rate limit.
- Before every buy, check Angel's live funds (getRMS); block only when Angel
  lacks funds, and ask the user to report any deposit or withdrawal missing
  from the Funds Register. Track every order until executed, rejected or
  cancelled, and show a clear reason for each rejection.
- Portal user passwords are stored only as salted hashes; 2FA is mandatory.
  A portal user's own 2FA seed is stored only encrypted (AES-256-GCM) with
  AUTH_ENCRYPTION_KEY, kept in F:\Family Office\secrets on the office PC.
- The one approved exception for broker secrets: each member's Angel API key,
  MPIN and TOTP seed for the automatic morning login live only in the
  encrypted vault on the office server. Never in git, the database, logs, the
  browser or `.env` files.
- Do not add payment billing yet.
- Do not hardcode private financial credentials.
- Tax policy: F&O, currency and commodity derivatives are business income;
  everything else (delivery and intraday equity) is STCG/LTCG.

## Tech Stack

Use:
- Next.js App Router
- React
- TypeScript
- Tailwind CSS
- Component-based architecture
- Mock data files for now

Avoid:
- Unnecessary external UI kits
- Heavy animation libraries
- Crypto-style design
- Consumer app look
- Hardcoded single-user logic
- Any real API secret

## UI Theme

Follow the approved Enterprise Blue Green theme.

Theme values:
- Background: #f5f7fb
- Main text: #111827
- Muted text: #667085
- Border: #e5e7eb
- Brand navy: #13284c
- Royal blue: #1e40af
- Bright blue: #2563eb
- Accent green: #10b981
- Danger red: #ef4444
- Warning amber: #f59e0b
- Sidebar top: #08162d
- Sidebar middle: #0d1d39
- Sidebar bottom: #071225
- Sidebar text: #eaf0ff

Visual style:
- Enterprise SaaS dashboard
- Family office command centre
- Institution-grade clarity
- Premium financial UI
- Soft shadows
- Large rounded cards
- Clean tables
- Executive summaries
- No emojis in production UI
- No cartoon elements
- No loud gradients except the approved soft background and sidebar

## SaaS-Ready Rules

Every future data model must support:
- tenant_id
- user roles
- audit logs
- feature flags
- future billing plans
- connector-based integrations

Even though the first tenant is only "V J Desai Family", do not build the app as a hardcoded single-family tool.

Use these concepts:
- Tenant
- Family member
- Legal entity
- PAN
- Broker account
- Demat account
- Mutual fund folio
- Insurance policy
- Tally company
- Document
- Exception
- Approval
- Audit log

## UI Modules

The current version has exactly these screens:
- Dashboard
- Family Members
- Broker Hub
- Funds Register (deposits into and withdrawals from Angel, checked against live funds; its check and latest pay-ins/payouts also show on the Dashboard)
- Watchlist (in the menu where Insurance Vault was; Insurance Vault is off the
  menu since 15 Dec 2026 but its page and data stay)
- Trade Import
- Tax Centre
- Reconciliation Centre
- Tally Sync
- Document Vault
- Workflow Centre
- Admin Settings
- Control Panel (roles, permissions and approval rules)
- Master Data (collapsible group)

There is no Bank Balances screen, no AI Desk screen and no visible Mutual Funds
screen — see "Out of Scope".

## Component Rules

Create reusable components:
- AppShell
- Sidebar
- Topbar
- PageHeader
- MetricCard
- ModuleCard
- Card
- Badge
- Button
- DataTable
- EmptyState

Keep components clean, typed and reusable.

## Code Quality Rules

Use TypeScript types.
Use clean naming.
Use small components.
Keep mock data separate from UI components.
Avoid duplication.
Run lint and build before final answer.
Explain what files were created or changed after each session.

## Security Rules

Never commit:
- Broker credentials
- API keys
- OTPs
- TOTP secrets
- Bank credentials
- Tally credentials
- Personal documents
- Production secrets

Use `.env.example` only. Broker login secrets live only in the office-server
vault (see "Current Build Scope").
