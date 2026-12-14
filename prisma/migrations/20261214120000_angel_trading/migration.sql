-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "OrderStatus" ADD VALUE 'QUEUED';
ALTER TYPE "OrderStatus" ADD VALUE 'SUBMITTING';

-- AlterTable
ALTER TABLE "BrokerAccount" ADD COLUMN     "fundsDetail" JSONB,
ADD COLUMN     "netMargin" DECIMAL(18,2) NOT NULL DEFAULT 0,
ADD COLUMN     "syncError" TEXT;

-- AlterTable
ALTER TABLE "Order" ADD COLUMN     "approverIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "averagePrice" DECIMAL(18,4),
ADD COLUMN     "brokerUniqueId" TEXT,
ADD COLUMN     "cancelRequestedAt" TIMESTAMP(3),
ADD COLUMN     "checkersRequired" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "createdById" TEXT,
ADD COLUMN     "orderTag" TEXT,
ADD COLUMN     "productType" TEXT,
ADD COLUMN     "segment" "TradingSegment",
ADD COLUMN     "statusReason" TEXT,
ADD COLUMN     "symbolToken" TEXT;

-- CreateTable
CREATE TABLE "PositionSnapshot" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "brokerAccountId" TEXT NOT NULL,
    "symbol" TEXT NOT NULL,
    "exchange" TEXT NOT NULL,
    "productType" TEXT NOT NULL,
    "netQty" DECIMAL(20,4) NOT NULL DEFAULT 0,
    "avgPrice" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "ltp" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "pnl" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "asOf" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PositionSnapshot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BrokerInstrument" (
    "id" TEXT NOT NULL,
    "broker" TEXT NOT NULL DEFAULT 'angelone',
    "exchange" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "symbol" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "instrumentType" TEXT NOT NULL,
    "expiry" TEXT,
    "strike" DECIMAL(18,4),
    "lotSize" INTEGER NOT NULL DEFAULT 1,
    "tickSize" DECIMAL(18,4) NOT NULL DEFAULT 0.05,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BrokerInstrument_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PositionSnapshot_tenantId_idx" ON "PositionSnapshot"("tenantId");

-- CreateIndex
CREATE INDEX "PositionSnapshot_brokerAccountId_idx" ON "PositionSnapshot"("brokerAccountId");

-- CreateIndex
CREATE INDEX "BrokerInstrument_symbol_idx" ON "BrokerInstrument"("symbol");

-- CreateIndex
CREATE INDEX "BrokerInstrument_name_idx" ON "BrokerInstrument"("name");

-- CreateIndex
CREATE UNIQUE INDEX "BrokerInstrument_broker_exchange_token_key" ON "BrokerInstrument"("broker", "exchange", "token");

-- CreateIndex
CREATE UNIQUE INDEX "Order_orderTag_key" ON "Order"("orderTag");

-- CreateIndex
CREATE INDEX "Order_status_idx" ON "Order"("status");

-- AddForeignKey
ALTER TABLE "PositionSnapshot" ADD CONSTRAINT "PositionSnapshot_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PositionSnapshot" ADD CONSTRAINT "PositionSnapshot_brokerAccountId_fkey" FOREIGN KEY ("brokerAccountId") REFERENCES "BrokerAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;

