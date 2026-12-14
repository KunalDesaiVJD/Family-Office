-- CreateEnum
CREATE TYPE "BrokerReportKind" AS ENUM ('CONTRACT_NOTE', 'LEDGER', 'TAX_PNL', 'TRADE_SUMMARY', 'SMARTAPI_TRADEBOOK');

-- CreateEnum
CREATE TYPE "ImportFileStatus" AS ENUM ('IMPORTED', 'SUPERSEDED', 'FAILED', 'SKIPPED');

-- CreateEnum
CREATE TYPE "BrokerTradeSource" AS ENUM ('CONTRACT_NOTE', 'TRADE_SUMMARY', 'SMARTAPI');

-- CreateTable
CREATE TABLE "BrokerImportFile" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "brokerAccountId" TEXT,
    "clientCode" TEXT NOT NULL,
    "kind" "BrokerReportKind" NOT NULL,
    "status" "ImportFileStatus" NOT NULL,
    "fileName" TEXT NOT NULL,
    "sourcePath" TEXT NOT NULL,
    "contentHash" TEXT NOT NULL,
    "periodFrom" DATE,
    "periodTo" DATE,
    "rowCount" INTEGER NOT NULL DEFAULT 0,
    "message" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BrokerImportFile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BrokerTrade" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "brokerAccountId" TEXT NOT NULL,
    "importFileId" TEXT,
    "source" "BrokerTradeSource" NOT NULL,
    "dedupeKey" TEXT NOT NULL,
    "tradeDate" DATE NOT NULL,
    "tradeTime" TEXT,
    "exchange" TEXT NOT NULL,
    "segment" TEXT NOT NULL,
    "product" TEXT NOT NULL,
    "symbol" TEXT NOT NULL,
    "scripName" TEXT NOT NULL,
    "isin" TEXT,
    "side" "OrderSide" NOT NULL,
    "quantity" DECIMAL(20,4) NOT NULL,
    "price" DECIMAL(18,4) NOT NULL,
    "netRate" DECIMAL(18,4),
    "value" DECIMAL(18,2) NOT NULL,
    "brokerage" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "otherCharges" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "orderNo" TEXT,
    "tradeNo" TEXT,
    "settlementNo" TEXT,
    "contractNoteNo" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BrokerTrade_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ContractNote" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "brokerAccountId" TEXT NOT NULL,
    "importFileId" TEXT,
    "contractNoteNo" TEXT NOT NULL,
    "exchange" TEXT NOT NULL,
    "tradeDate" DATE NOT NULL,
    "settlementDate" DATE,
    "payInPayOut" DECIMAL(18,2) NOT NULL,
    "brokerage" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "stt" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "gst" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "exchangeCharges" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "sebiFees" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "stampDuty" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "otherCharges" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "tradeCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ContractNote_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BrokerLedgerEntry" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "brokerAccountId" TEXT NOT NULL,
    "importFileId" TEXT,
    "book" TEXT NOT NULL DEFAULT 'Combined',
    "entryDate" DATE NOT NULL,
    "sequence" INTEGER NOT NULL,
    "exchange" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "debit" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "credit" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "balance" DECIMAL(18,2) NOT NULL,
    "isOpening" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BrokerLedgerEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BrokerPnlStatement" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "brokerAccountId" TEXT NOT NULL,
    "importFileId" TEXT,
    "financialYear" TEXT NOT NULL,
    "periodFrom" DATE NOT NULL,
    "periodTo" DATE NOT NULL,
    "summary" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BrokerPnlStatement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BrokerRealisedPnl" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "brokerAccountId" TEXT NOT NULL,
    "statementId" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "section" TEXT NOT NULL,
    "isin" TEXT,
    "symbol" TEXT NOT NULL,
    "quantity" DECIMAL(20,4) NOT NULL,
    "buyDate" DATE,
    "sellDate" DATE,
    "buyValue" DECIMAL(18,2) NOT NULL,
    "sellValue" DECIMAL(18,2) NOT NULL,
    "charges" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "stt" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "netPnl" DECIMAL(18,2) NOT NULL,
    "longTerm" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "shortTerm" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "purchaseType" TEXT,
    "raw" JSONB,

    CONSTRAINT "BrokerRealisedPnl_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BrokerDividend" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "brokerAccountId" TEXT NOT NULL,
    "statementId" TEXT NOT NULL,
    "isin" TEXT,
    "symbol" TEXT NOT NULL,
    "exDate" DATE NOT NULL,
    "quantity" DECIMAL(20,4) NOT NULL,
    "rate" DECIMAL(18,4) NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,

    CONSTRAINT "BrokerDividend_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "BrokerImportFile_tenantId_idx" ON "BrokerImportFile"("tenantId");

-- CreateIndex
CREATE INDEX "BrokerImportFile_brokerAccountId_idx" ON "BrokerImportFile"("brokerAccountId");

-- CreateIndex
CREATE UNIQUE INDEX "BrokerImportFile_tenantId_contentHash_key" ON "BrokerImportFile"("tenantId", "contentHash");

-- CreateIndex
CREATE INDEX "BrokerTrade_tenantId_idx" ON "BrokerTrade"("tenantId");

-- CreateIndex
CREATE INDEX "BrokerTrade_brokerAccountId_tradeDate_idx" ON "BrokerTrade"("brokerAccountId", "tradeDate");

-- CreateIndex
CREATE UNIQUE INDEX "BrokerTrade_brokerAccountId_dedupeKey_key" ON "BrokerTrade"("brokerAccountId", "dedupeKey");

-- CreateIndex
CREATE INDEX "ContractNote_tenantId_idx" ON "ContractNote"("tenantId");

-- CreateIndex
CREATE INDEX "ContractNote_brokerAccountId_tradeDate_idx" ON "ContractNote"("brokerAccountId", "tradeDate");

-- CreateIndex
CREATE UNIQUE INDEX "ContractNote_brokerAccountId_contractNoteNo_exchange_key" ON "ContractNote"("brokerAccountId", "contractNoteNo", "exchange");

-- CreateIndex
CREATE INDEX "BrokerLedgerEntry_tenantId_idx" ON "BrokerLedgerEntry"("tenantId");

-- CreateIndex
CREATE INDEX "BrokerLedgerEntry_brokerAccountId_book_entryDate_idx" ON "BrokerLedgerEntry"("brokerAccountId", "book", "entryDate");

-- CreateIndex
CREATE INDEX "BrokerPnlStatement_tenantId_idx" ON "BrokerPnlStatement"("tenantId");

-- CreateIndex
CREATE UNIQUE INDEX "BrokerPnlStatement_brokerAccountId_financialYear_key" ON "BrokerPnlStatement"("brokerAccountId", "financialYear");

-- CreateIndex
CREATE INDEX "BrokerRealisedPnl_tenantId_idx" ON "BrokerRealisedPnl"("tenantId");

-- CreateIndex
CREATE INDEX "BrokerRealisedPnl_statementId_idx" ON "BrokerRealisedPnl"("statementId");

-- CreateIndex
CREATE INDEX "BrokerDividend_tenantId_idx" ON "BrokerDividend"("tenantId");

-- CreateIndex
CREATE INDEX "BrokerDividend_statementId_idx" ON "BrokerDividend"("statementId");

-- AddForeignKey
ALTER TABLE "BrokerImportFile" ADD CONSTRAINT "BrokerImportFile_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BrokerImportFile" ADD CONSTRAINT "BrokerImportFile_brokerAccountId_fkey" FOREIGN KEY ("brokerAccountId") REFERENCES "BrokerAccount"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BrokerTrade" ADD CONSTRAINT "BrokerTrade_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BrokerTrade" ADD CONSTRAINT "BrokerTrade_brokerAccountId_fkey" FOREIGN KEY ("brokerAccountId") REFERENCES "BrokerAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BrokerTrade" ADD CONSTRAINT "BrokerTrade_importFileId_fkey" FOREIGN KEY ("importFileId") REFERENCES "BrokerImportFile"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContractNote" ADD CONSTRAINT "ContractNote_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContractNote" ADD CONSTRAINT "ContractNote_brokerAccountId_fkey" FOREIGN KEY ("brokerAccountId") REFERENCES "BrokerAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContractNote" ADD CONSTRAINT "ContractNote_importFileId_fkey" FOREIGN KEY ("importFileId") REFERENCES "BrokerImportFile"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BrokerLedgerEntry" ADD CONSTRAINT "BrokerLedgerEntry_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BrokerLedgerEntry" ADD CONSTRAINT "BrokerLedgerEntry_brokerAccountId_fkey" FOREIGN KEY ("brokerAccountId") REFERENCES "BrokerAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BrokerLedgerEntry" ADD CONSTRAINT "BrokerLedgerEntry_importFileId_fkey" FOREIGN KEY ("importFileId") REFERENCES "BrokerImportFile"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BrokerPnlStatement" ADD CONSTRAINT "BrokerPnlStatement_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BrokerPnlStatement" ADD CONSTRAINT "BrokerPnlStatement_brokerAccountId_fkey" FOREIGN KEY ("brokerAccountId") REFERENCES "BrokerAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BrokerPnlStatement" ADD CONSTRAINT "BrokerPnlStatement_importFileId_fkey" FOREIGN KEY ("importFileId") REFERENCES "BrokerImportFile"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BrokerRealisedPnl" ADD CONSTRAINT "BrokerRealisedPnl_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BrokerRealisedPnl" ADD CONSTRAINT "BrokerRealisedPnl_brokerAccountId_fkey" FOREIGN KEY ("brokerAccountId") REFERENCES "BrokerAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BrokerRealisedPnl" ADD CONSTRAINT "BrokerRealisedPnl_statementId_fkey" FOREIGN KEY ("statementId") REFERENCES "BrokerPnlStatement"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BrokerDividend" ADD CONSTRAINT "BrokerDividend_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BrokerDividend" ADD CONSTRAINT "BrokerDividend_brokerAccountId_fkey" FOREIGN KEY ("brokerAccountId") REFERENCES "BrokerAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BrokerDividend" ADD CONSTRAINT "BrokerDividend_statementId_fkey" FOREIGN KEY ("statementId") REFERENCES "BrokerPnlStatement"("id") ON DELETE CASCADE ON UPDATE CASCADE;

