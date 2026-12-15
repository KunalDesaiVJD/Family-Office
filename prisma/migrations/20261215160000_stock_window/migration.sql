-- Stock window: per-user chart layouts and the Trendlyne research cache.
CREATE TABLE "ChartLayout" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "exchange" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "data" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ChartLayout_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ChartLayout_userId_exchange_token_key" ON "ChartLayout"("userId", "exchange", "token");
CREATE INDEX "ChartLayout_tenantId_idx" ON "ChartLayout"("tenantId");
ALTER TABLE "ChartLayout" ADD CONSTRAINT "ChartLayout_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ChartLayout" ADD CONSTRAINT "ChartLayout_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "StockResearch" (
    "id" TEXT NOT NULL,
    "symbol" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "data" JSONB,
    "error" TEXT,
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "fetchedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "StockResearch_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "StockResearch_symbol_kind_key" ON "StockResearch"("symbol", "kind");
