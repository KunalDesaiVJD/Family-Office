# Going live: Supabase + Vercel

The portal on Vercel reads every screen from Supabase Postgres. Only signed-in
users (password plus 2FA) see data. Angel One secrets never leave the office
PC vault; the office PC is the only machine that calls Angel.

## 1. Supabase project

1. Create a project (region Mumbai, `ap-south-1`).
2. In **Project Settings > Database > Connection string** copy two URLs:
   - **Transaction pooler** (port 6543), for Vercel. Append
     `?pgbouncer=true&connection_limit=1`.
   - **Session pooler** (port 5432), for migrations and scripts.

## 2. Schema, reference data and the first admin

Run on any trusted computer with the repo, using the session pooler URL:

```
DATABASE_URL="<session pooler URL>" npx prisma migrate deploy
DATABASE_URL="<session pooler URL>" npm run prisma:seed
DATABASE_URL="<session pooler URL>" npm run admin:create
```

The seed creates only reference data: plans, roles, the tenant, feature flags,
default approval rules and the 11 Angel account holders. `admin:create` asks
for your email, name and password (hidden) and creates a Family Admin. Running
it again for the same email resets the password and 2FA.

## 3. Vercel environment variables (Production)

| Name | Value |
| --- | --- |
| `DATABASE_URL` | Transaction pooler URL from step 1 |
| `AUTH_ENCRYPTION_KEY` | Output of `openssl rand -base64 32`. Keep a copy offline. |
| `FWOS_TENANT_SLUG` | `vj-desai-family` |

Redeploy. Open the site, sign in, and scan the 2FA setup key into Google or
Microsoft Authenticator.

## 4. Office PC

The office PC's trading engine writes Angel balances, holdings, orders and
trades into the same Supabase database. Point its `database_url` secret at the
session pooler URL. Its Angel API keys, MPINs and TOTP seeds stay in the
office vault.
