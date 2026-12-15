-- CreateEnum
CREATE TYPE "TallyPostingKind" AS ENUM ('TRADES', 'CHARGES', 'FUNDS_IN', 'FUNDS_OUT', 'BONUS', 'SPLIT');

-- CreateEnum
CREATE TYPE "TallyPostingStatus" AS ENUM ('PENDING', 'APPROVED', 'POSTED', 'IN_TALLY', 'FAILED', 'REJECTED');

-- CreateEnum
CREATE TYPE "TallyCheckStatus" AS ENUM ('MATCHED', 'DIFFERENCE', 'WAITING');

-- AlterTable
ALTER TABLE "TallyCompany" ADD COLUMN     "angelBalance" DECIMAL(18,2),
ADD COLUMN     "angelBalanceDate" DATE,
ADD COLUMN     "autoPost" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "bankLedger" TEXT,
ADD COLUMN     "brokerAccountId" TEXT,
ADD COLUMN     "brokerBalance" DECIMAL(18,2) NOT NULL DEFAULT 0,
ADD COLUMN     "brokerBalanceOnAngelDate" DECIMAL(18,2),
ADD COLUMN     "brokerLedger" TEXT NOT NULL DEFAULT 'Angel Broking Pvt Ltd',
ADD COLUMN     "chargesLedger" TEXT NOT NULL DEFAULT 'Demat Charges',
ADD COLUMN     "investmentLedger" TEXT NOT NULL DEFAULT 'Share Investments',
ADD COLUMN     "postFrom" DATE,
ADD COLUMN     "stockUnit" TEXT NOT NULL DEFAULT 'nos',
ADD COLUMN     "tallyOnline" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "TallyPosting" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "tallyCompanyId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "kind" "TallyPostingKind" NOT NULL,
    "voucherDate" DATE NOT NULL,
    "voucherType" TEXT NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "angelAmount" DECIMAL(18,2) NOT NULL,
    "lines" JSONB NOT NULL,
    "source" TEXT NOT NULL,
    "estimated" BOOLEAN NOT NULL DEFAULT false,
    "status" "TallyPostingStatus" NOT NULL DEFAULT 'PENDING',
    "tallyVoucher" TEXT,
    "error" TEXT,
    "approvedById" TEXT,
    "approvedAt" TIMESTAMP(3),
    "postedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TallyPosting_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TallyStockBalance" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "tallyCompanyId" TEXT NOT NULL,
    "itemName" TEXT NOT NULL,
    "quantity" DECIMAL(20,4) NOT NULL,
    "value" DECIMAL(18,2) NOT NULL,
    "asOf" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TallyStockBalance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TallyItemMap" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "tallyCompanyId" TEXT NOT NULL,
    "angelKey" TEXT NOT NULL,
    "itemName" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TallyItemMap_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TallyCheck" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "tallyCompanyId" TEXT NOT NULL,
    "area" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "checkDate" DATE,
    "label" TEXT NOT NULL,
    "angelValue" DECIMAL(20,4),
    "tallyValue" DECIMAL(20,4),
    "difference" DECIMAL(20,4),
    "status" "TallyCheckStatus" NOT NULL,
    "reason" TEXT,
    "asOf" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TallyCheck_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "TallyPosting_tenantId_idx" ON "TallyPosting"("tenantId");

-- CreateIndex
CREATE INDEX "TallyPosting_tallyCompanyId_status_idx" ON "TallyPosting"("tallyCompanyId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "TallyPosting_tallyCompanyId_key_key" ON "TallyPosting"("tallyCompanyId", "key");

-- CreateIndex
CREATE INDEX "TallyStockBalance_tenantId_idx" ON "TallyStockBalance"("tenantId");

-- CreateIndex
CREATE UNIQUE INDEX "TallyStockBalance_tallyCompanyId_itemName_key" ON "TallyStockBalance"("tallyCompanyId", "itemName");

-- CreateIndex
CREATE INDEX "TallyItemMap_tenantId_idx" ON "TallyItemMap"("tenantId");

-- CreateIndex
CREATE UNIQUE INDEX "TallyItemMap_tallyCompanyId_angelKey_key" ON "TallyItemMap"("tallyCompanyId", "angelKey");

-- CreateIndex
CREATE INDEX "TallyCheck_tenantId_idx" ON "TallyCheck"("tenantId");

-- CreateIndex
CREATE INDEX "TallyCheck_tallyCompanyId_status_idx" ON "TallyCheck"("tallyCompanyId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "TallyCheck_tallyCompanyId_key_key" ON "TallyCheck"("tallyCompanyId", "key");

-- AddForeignKey
ALTER TABLE "TallyPosting" ADD CONSTRAINT "TallyPosting_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TallyPosting" ADD CONSTRAINT "TallyPosting_tallyCompanyId_fkey" FOREIGN KEY ("tallyCompanyId") REFERENCES "TallyCompany"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TallyStockBalance" ADD CONSTRAINT "TallyStockBalance_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TallyStockBalance" ADD CONSTRAINT "TallyStockBalance_tallyCompanyId_fkey" FOREIGN KEY ("tallyCompanyId") REFERENCES "TallyCompany"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TallyItemMap" ADD CONSTRAINT "TallyItemMap_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TallyItemMap" ADD CONSTRAINT "TallyItemMap_tallyCompanyId_fkey" FOREIGN KEY ("tallyCompanyId") REFERENCES "TallyCompany"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TallyCheck" ADD CONSTRAINT "TallyCheck_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TallyCheck" ADD CONSTRAINT "TallyCheck_tallyCompanyId_fkey" FOREIGN KEY ("tallyCompanyId") REFERENCES "TallyCompany"("id") ON DELETE CASCADE ON UPDATE CASCADE;

