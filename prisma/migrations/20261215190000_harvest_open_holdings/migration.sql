-- Angel tax P&L open holdings (long/short-term split) and per-taxpayer harvesting inputs.
CREATE TABLE "BrokerOpenHolding" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "brokerAccountId" TEXT NOT NULL,
    "statementId" TEXT NOT NULL,
    "asOf" DATE NOT NULL,
    "isin" TEXT,
    "symbol" TEXT NOT NULL,
    "quantity" DECIMAL(20,4) NOT NULL,
    "avgBuyPrice" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "buyValue" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "closingRate" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "stUnrealised" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "ltUnrealised" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "ltQty" DECIMAL(20,4) NOT NULL DEFAULT 0,
    "stQty" DECIMAL(20,4) NOT NULL DEFAULT 0,
    CONSTRAINT "BrokerOpenHolding_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "BrokerOpenHolding_tenantId_idx" ON "BrokerOpenHolding"("tenantId");
CREATE INDEX "BrokerOpenHolding_statementId_idx" ON "BrokerOpenHolding"("statementId");
ALTER TABLE "BrokerOpenHolding" ADD CONSTRAINT "BrokerOpenHolding_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "BrokerOpenHolding" ADD CONSTRAINT "BrokerOpenHolding_brokerAccountId_fkey" FOREIGN KEY ("brokerAccountId") REFERENCES "BrokerAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "BrokerOpenHolding" ADD CONSTRAINT "BrokerOpenHolding_statementId_fkey" FOREIGN KEY ("statementId") REFERENCES "BrokerPnlStatement"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "HarvestProfile" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "taxpayerKey" TEXT NOT NULL,
    "surcharge" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "bfStLoss" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "bfLtLoss" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "otherSt" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "otherLt" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "HarvestProfile_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "HarvestProfile_tenantId_taxpayerKey_key" ON "HarvestProfile"("tenantId", "taxpayerKey");
ALTER TABLE "HarvestProfile" ADD CONSTRAINT "HarvestProfile_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
