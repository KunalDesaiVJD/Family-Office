# Tax Centre

The Tax Centre (`/tax-centre`) presents the output of the portfolio ledger as
capital-gains schedules for **internal review and CA verification**. It performs
no filing and gives no tax advice.

> **Prepared for internal review and CA verification.**
> Contract note and broker ledger reconciliation should be completed before
> filing.

Page: [`src/app/(app)/tax-centre/page.tsx`](src/app/(app)/tax-centre/page.tsx) ·
View: [`src/components/tax/TaxCentreClient.tsx`](src/components/tax/TaxCentreClient.tsx).

---

## What the Tax Centre calculates

It runs the pure FIFO engine
([PORTFOLIO_LEDGER.md](PORTFOLIO_LEDGER.md)) over the imported/mock trades at
render and shows:

**KPI cards** — Total realised gain, STCG, LTCG, Unrealised gain, Open lots,
Sold lots, Total charges, Trades pending review.

**Filters** — Financial year, Family member, PAN, Broker account, Client code
(masked), Symbol, ISIN, Gain type, Source. Filters recompute the KPIs and tables
live.

**Tables**
- Realised gains (grouped by financial year × gain type)
- Unrealised holdings (valued at latest price; "Price pending" when unavailable)
- Open lots (FIFO buy lots still held)
- Closed lots (matched buy→sell with realised gain, holding days, gain type)
- Trade history (normalised trade book)
- Import batches (feeding the ledger)

**Reports & exports** — CA Excel, Capital Gain Report PDF, Broker-wise Trade
Report, PAN-wise Report. These are **placeholders** (disabled) until the
reporting service is built.

All figures are labelled as calculation support requiring CA verification.

---

## What remains for CA verification

- Final tax treatment, set-offs and carry-forward of losses.
- Grandfathering (31 Jan 2018 fair value) for LTCG on listed equity.
- Corporate-action adjustments (splits, bonuses, mergers, buybacks).
- Intraday and F&O treatment (tracked separately, not classified STCG/LTCG here).
- Reconciliation of contract notes and broker ledgers before the return is filed.

The Tax Centre computes; the CA verifies and files.

---

## Data source (mock → live)

Today the centre reads the shared mock ledger
([`src/data/mockPortfolio.ts`](src/data/mockPortfolio.ts)) built from
[`src/data/mockTrades.ts`](src/data/mockTrades.ts). The mock includes both an
LTCG example (RELIANCE held > 12 months) and STCG examples (INFY, ICICIBANK,
part of HDFCBANK), open and closed lots, and a pending-price holding (ITC).

When live Angel trades or imported statements are available, they flow through
the **same** `normalizeTrades → buildFifoLots → buildPortfolioLedger` pipeline —
the Tax Centre UI is unchanged.

---

## How reports will be exported later

Planned once the reporting service lands:

1. **CA Excel export** — per-PAN STCG/LTCG schedules with lot-level detail and
   allocated charges.
2. **Capital Gain Report PDF** — filing-ready summary with disclaimers.
3. **Broker-wise / PAN-wise reports** — grouped closed-lot schedules.

Exports will be generated server-side from the same `PortfolioHoldingLedger`
object, so the numbers on screen and in the export are guaranteed to match.

---

## Compliance

- No real Angel credentials, client codes, PANs, contract notes or bank data.
- Client codes are masked (e.g. `ANG****1234`).
- Trading remains disabled — the Tax Centre is read-only.
- No investment or tax advice is provided.

## Tax harvesting (Tax Centre > Tax harvesting, `/tax-centre/harvesting`)

Planner in `src/lib/tax/harvest.ts` (pure, tested in `tests/harvest.test.ts`); data in
`src/server/data/harvest.ts`; orders in `src/app/(app)/tax-centre/harvesting/actions.ts`.

- One taxpayer per PAN. Realised STCG/LTCG for the current tax year come from the FIFO
  closed lots; open delivery lots are priced at the latest holdings LTP.
- Rules (Income-tax Act, 2025, tax year 2026-27): STCG 20% (s.196), LTCG 12.5% above
  Rs 1,25,000 (s.198), short-term loss sets off against both, long-term loss only against
  long-term, exemption after set-off, 4% cess, surcharge chosen on screen (cap 15%).
- Suggestions follow FIFO per demat (oldest shares go first). Pass 1 books losses while the
  tax saved beats round-trip charges; pass 2 fills the unused LTCG exemption (cost step-up).
- Positions are held back when our books differ from Angel's holdings, the account traded
  that share today, there is no price, or a buy-back is pending.
- "Sell today" sends a `TAX_HARVEST_SELL` basket through the normal order checks and saves a
  `TAX_HARVEST_BUYBACK` draft basket (`notBefore` = 09:15 IST next weekday). The buy-back buys
  the filled sell quantity at the latest LTP plus 0.2%, limit orders only.

### Harvesting v2 (15 Dec 2026)

- Starting point per account: Angel's tax P&L statement for the year (`BrokerOpenHolding`,
  parsed from "Open Holdings as of" + "Qty Breakup": long/short-term quantity and unrealised
  P&L by Angel's depository FIFO since 2010, grandfathered cost included). Realised STCG/LTCG
  come from the statement summary. Every delivery trade after the statement date is replayed
  FIFO on top. Accounts without a statement use our books. The engine backfills open holdings
  for statements imported earlier on its next folder scan.
- Quantities are matched to Angel's live holdings where the account is connected; accounts not
  connected are planned but marked "plan only" (no orders).
- `HarvestProfile` per taxpayer: surcharge band, short/long-term losses brought forward, gains
  outside these accounts. 31 March view, what-if simulator (`simulateSale`) and CSV export
  (`/tax-centre/harvesting/export`).
