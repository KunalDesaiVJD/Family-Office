-- Named watchlists: each user may keep several (tabs on the Trade screen).
-- Existing symbols move into one list per user, named "Watchlist 1".

-- CreateTable
CREATE TABLE "Watchlist" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "Watchlist_pkey" PRIMARY KEY ("id")
);

-- Backfill: one list per user that already has symbols.
INSERT INTO "Watchlist" ("id", "tenantId", "userId", "name", "sortOrder", "updatedAt")
SELECT 'wl' || md5("userId" || clock_timestamp()::text), "tenantId", "userId", 'Watchlist 1', 0, CURRENT_TIMESTAMP
FROM (SELECT DISTINCT "tenantId", "userId" FROM "WatchlistItem") AS owners;

ALTER TABLE "WatchlistItem" ADD COLUMN "watchlistId" TEXT;
UPDATE "WatchlistItem" AS i SET "watchlistId" = w."id" FROM "Watchlist" AS w WHERE w."userId" = i."userId";
ALTER TABLE "WatchlistItem" ALTER COLUMN "watchlistId" SET NOT NULL;

-- DropIndex
DROP INDEX "WatchlistItem_userId_exchange_token_key";

-- CreateIndex
CREATE INDEX "Watchlist_tenantId_idx" ON "Watchlist"("tenantId");
CREATE INDEX "Watchlist_userId_idx" ON "Watchlist"("userId");
CREATE INDEX "WatchlistItem_userId_idx" ON "WatchlistItem"("userId");
CREATE UNIQUE INDEX "WatchlistItem_watchlistId_exchange_token_key" ON "WatchlistItem"("watchlistId", "exchange", "token");

-- AddForeignKey
ALTER TABLE "Watchlist" ADD CONSTRAINT "Watchlist_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Watchlist" ADD CONSTRAINT "Watchlist_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "WatchlistItem" ADD CONSTRAINT "WatchlistItem_watchlistId_fkey" FOREIGN KEY ("watchlistId") REFERENCES "Watchlist"("id") ON DELETE CASCADE ON UPDATE CASCADE;
