# Deployment: Family Wealth OS

All data and programs run on the office PC under `F:\Family Office`. Setup,
updates and backups are in [deploy/windows/SETUP-WINDOWS.md](deploy/windows/SETUP-WINDOWS.md);
the folder layout and file names are in [deploy/windows/FOLDER-GUIDE.md](deploy/windows/FOLDER-GUIDE.md).

## Vercel (familyoffice-ten.vercel.app)

Vercel builds this repository as usual but holds no data. `src/middleware.ts`
passes every request through to the portal on the PC when these Production
environment variables are set:

| Variable | Value |
| --- | --- |
| `FWOS_UPSTREAM_ORIGIN` | The PC's Tailscale Funnel address, `https://<pc>.<tailnet>.ts.net` |
| `FWOS_UPSTREAM_SECRET` | Same value as `F:\Family Office\secrets\proxy_secret` |

Without them, the Vercel site shows the sign-in page and sign-in reports that
the portal is not configured. Never set `DATABASE_URL`, `AUTH_ENCRYPTION_KEY`
or any broker secret on Vercel.

## Office PC

The portal runs on `127.0.0.1:3000` only and refuses any request without the
`x-fwos-proxy-secret` header that the Vercel site adds. Server actions accept
the origins in `FWOS_PUBLIC_HOSTS` (default `familyoffice-ten.vercel.app`).
