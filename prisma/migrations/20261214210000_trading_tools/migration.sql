-- CreateEnum
CREATE TYPE "EngineRequestStatus" AS ENUM ('PENDING', 'RUNNING', 'DONE', 'FAILED');

-- CreateEnum
CREATE TYPE "GttStatus" AS ENUM ('PENDING_APPROVAL', 'QUEUED', 'ACTIVE', 'TRIGGERED', 'CANCEL_REQUESTED', 'CANCELLED', 'REJECTED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "BasketStatus" AS ENUM ('DRAFT', 'SUBMITTED');

-- CreateTable
CREATE TABLE "EngineRequest" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "brokerAccountId" TEXT,
    "kind" TEXT NOT NULL,
    "params" JSONB NOT NULL,
    "status" "EngineRequestStatus" NOT NULL DEFAULT 'PENDING',
    "result" JSONB,
    "error" TEXT,
    "requestedById" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EngineRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GttRule" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "brokerAccountId" TEXT NOT NULL,
    "symbol" TEXT NOT NULL,
    "exchange" TEXT NOT NULL,
    "symbolToken" TEXT NOT NULL,
    "segment" "TradingSegment" NOT NULL,
    "productType" TEXT NOT NULL,
    "side" "OrderSide" NOT NULL,
    "quantity" DECIMAL(20,4) NOT NULL,
    "triggerPrice" DECIMAL(18,4) NOT NULL,
    "limitPrice" DECIMAL(18,4) NOT NULL,
    "leg" TEXT NOT NULL DEFAULT 'SINGLE',
    "ocoGroupId" TEXT,
    "status" "GttStatus" NOT NULL DEFAULT 'PENDING_APPROVAL',
    "statusReason" TEXT,
    "brokerRuleId" TEXT,
    "brokerStatusText" TEXT,
    "validDays" INTEGER NOT NULL DEFAULT 365,
    "createdById" TEXT NOT NULL,
    "checkersRequired" INTEGER NOT NULL DEFAULT 0,
    "approverIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "triggeredAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GttRule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Basket" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "status" "BasketStatus" NOT NULL DEFAULT 'DRAFT',
    "createdById" TEXT NOT NULL,
    "submittedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Basket_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BasketLeg" (
    "id" TEXT NOT NULL,
    "basketId" TEXT NOT NULL,
    "brokerAccountId" TEXT NOT NULL,
    "exchange" TEXT NOT NULL,
    "symbolToken" TEXT NOT NULL,
    "symbol" TEXT NOT NULL,
    "side" "OrderSide" NOT NULL,
    "productType" TEXT NOT NULL,
    "quantity" DECIMAL(20,4) NOT NULL,
    "limitPrice" DECIMAL(18,4) NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,
    "orderId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BasketLeg_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TradingHalt" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "brokerAccountId" TEXT,
    "reason" TEXT NOT NULL,
    "haltedById" TEXT NOT NULL,
    "liftedAt" TIMESTAMP(3),
    "liftedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TradingHalt_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "EngineRequest_tenantId_idx" ON "EngineRequest"("tenantId");

-- CreateIndex
CREATE INDEX "EngineRequest_status_createdAt_idx" ON "EngineRequest"("status", "createdAt");

-- CreateIndex
CREATE INDEX "GttRule_tenantId_idx" ON "GttRule"("tenantId");

-- CreateIndex
CREATE INDEX "GttRule_brokerAccountId_idx" ON "GttRule"("brokerAccountId");

-- CreateIndex
CREATE INDEX "GttRule_status_idx" ON "GttRule"("status");

-- CreateIndex
CREATE INDEX "GttRule_ocoGroupId_idx" ON "GttRule"("ocoGroupId");

-- CreateIndex
CREATE INDEX "Basket_tenantId_idx" ON "Basket"("tenantId");

-- CreateIndex
CREATE UNIQUE INDEX "BasketLeg_orderId_key" ON "BasketLeg"("orderId");

-- CreateIndex
CREATE INDEX "BasketLeg_basketId_idx" ON "BasketLeg"("basketId");

-- CreateIndex
CREATE INDEX "TradingHalt_tenantId_idx" ON "TradingHalt"("tenantId");

-- CreateIndex
CREATE INDEX "TradingHalt_brokerAccountId_idx" ON "TradingHalt"("brokerAccountId");

-- AddForeignKey
ALTER TABLE "EngineRequest" ADD CONSTRAINT "EngineRequest_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GttRule" ADD CONSTRAINT "GttRule_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GttRule" ADD CONSTRAINT "GttRule_brokerAccountId_fkey" FOREIGN KEY ("brokerAccountId") REFERENCES "BrokerAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Basket" ADD CONSTRAINT "Basket_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BasketLeg" ADD CONSTRAINT "BasketLeg_basketId_fkey" FOREIGN KEY ("basketId") REFERENCES "Basket"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BasketLeg" ADD CONSTRAINT "BasketLeg_brokerAccountId_fkey" FOREIGN KEY ("brokerAccountId") REFERENCES "BrokerAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BasketLeg" ADD CONSTRAINT "BasketLeg_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TradingHalt" ADD CONSTRAINT "TradingHalt_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TradingHalt" ADD CONSTRAINT "TradingHalt_brokerAccountId_fkey" FOREIGN KEY ("brokerAccountId") REFERENCES "BrokerAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;

