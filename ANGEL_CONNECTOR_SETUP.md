# Angel One integration

Angel One (SmartAPI) is called only by the **Angel engine** on the office PC
(`apps/api/src/engine`, Task Scheduler "Family Wealth OS Angel Engine"), so
every call, and every order, leaves from the office's static IP. The portal and
the Vercel site never call Angel: they read what the engine writes to the
database and queue orders for it.

## Keys

Each account's client code, SmartAPI key, MPIN and TOTP seed are entered on the
PC with `deploy\windows\angel-vault.ps1`. They are sealed with AES-256-GCM in
`secrets\angel-vault.json`; the vault key is sealed with Windows DPAPI
(LocalMachine) in `secrets\angel-vault-master.key`. They are never stored in
git, the database, logs, `.env` files or the browser. The script links the
client code to a family member (`BrokerAccount.credentialRef = vault:angel/<code>`).

## What the engine does (India time)

| When | What | SmartAPI |
| --- | --- | --- |
| First call of the day, and after any expired session | Login with MPIN and a TOTP code | `loginByPassword` |
| Every 5 min, 08:45 to 23:45 (hourly otherwise) | Funds, holdings, positions, order book, fills | `getRMS`, `getAllHolding`, `getPosition`, `getOrderBook`, `getTradeBook` |
| Every second | Send approved orders and cancellations | `margin/v1/batch`, `getRMS`, `placeOrder`, `cancelOrder` |
| Every 3 sec | Track open orders until executed, rejected or cancelled | `order/v1/details/{uniqueorderid}` |
| Daily | Instrument list | `OpenAPIScripMaster.json` |
| 23:50 | Logout | `logout` |

Calls are spaced to Angel's per-endpoint limits (counted per client code);
place, modify and cancel share Angel's 9-per-second limit.

## Order rules

- Limit orders only, DAY validity, regular variety. Products: Delivery and
  Intraday for equity; Carry forward and Intraday for F&O, currency, MCX.
- The ticket checks lot size and tick size; the Control Panel grants and
  approval policies decide whether the order is queued, needs checkers or is
  blocked. A maker never approves their own order.
- Nothing is sent while **Live trading** (feature flag `controlledTrading`) is
  off. The Family Admin switches it on the Trade screen.
- Before sending, the engine checks the PC's public IP equals the registered
  static IP, checks Angel's margin and funds for a buy (blocking only when
  Angel lacks funds, and pointing to the Funds Register), and checks the
  holding for a delivery sell.
- Every status change writes an `OrderEvent` row and a hash-chained audit entry.
  Angel's rejection text is shown on the order.
