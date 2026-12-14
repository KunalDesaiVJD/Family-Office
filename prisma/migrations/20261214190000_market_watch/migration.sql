-- CreateTable
CREATE TABLE "WatchlistItem" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "exchange" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "symbol" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WatchlistItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LiveQuote" (
    "id" TEXT NOT NULL,
    "exchange" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "symbol" TEXT NOT NULL,
    "ltp" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "open" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "high" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "low" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "prevClose" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "change" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "changePct" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "volume" BIGINT NOT NULL DEFAULT 0,
    "avgPrice" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "lastQty" INTEGER NOT NULL DEFAULT 0,
    "totBuyQty" BIGINT NOT NULL DEFAULT 0,
    "totSellQty" BIGINT NOT NULL DEFAULT 0,
    "upperCircuit" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "lowerCircuit" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "week52High" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "week52Low" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "openInterest" BIGINT NOT NULL DEFAULT 0,
    "depth" JSONB,
    "feedTime" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LiveQuote_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CandleSeries" (
    "id" TEXT NOT NULL,
    "exchange" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "interval" TEXT NOT NULL,
    "candles" JSONB,
    "error" TEXT,
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "fetchedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CandleSeries_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "WatchlistItem_tenantId_idx" ON "WatchlistItem"("tenantId");

-- CreateIndex
CREATE UNIQUE INDEX "WatchlistItem_userId_exchange_token_key" ON "WatchlistItem"("userId", "exchange", "token");

-- CreateIndex
CREATE UNIQUE INDEX "LiveQuote_exchange_token_key" ON "LiveQuote"("exchange", "token");

-- CreateIndex
CREATE UNIQUE INDEX "CandleSeries_exchange_token_interval_key" ON "CandleSeries"("exchange", "token", "interval");

-- AddForeignKey
ALTER TABLE "WatchlistItem" ADD CONSTRAINT "WatchlistItem_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WatchlistItem" ADD CONSTRAINT "WatchlistItem_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Every active Family Admin may create, approve, modify and cancel orders on
-- every account and segment (what create-admin grants). Add that grant where
-- it is missing, so the admin is never told "No permission to create orders".
-- Approval rules still apply and nobody can approve their own order.
INSERT INTO "PermissionGrant" ("id", "tenantId", "userId", "canCreate", "canApprove", "canModify", "canCancel", "active", "createdAt", "updatedAt")
SELECT 'grant_admin_' || u."id", u."tenantId", u."id", true, true, true, true, true, NOW(), NOW()
FROM "User" u
WHERE u."roleId" = 'role_family_admin'
  AND u."status" = 'ACTIVE'
  AND NOT EXISTS (
    SELECT 1 FROM "PermissionGrant" g
    WHERE g."userId" = u."id" AND g."active" AND g."canCreate" AND g."brokerAccountId" IS NULL AND g."segment" IS NULL
  )
ON CONFLICT ("id") DO UPDATE SET "active" = true, "canCreate" = true, "canApprove" = true, "canModify" = true, "canCancel" = true;
