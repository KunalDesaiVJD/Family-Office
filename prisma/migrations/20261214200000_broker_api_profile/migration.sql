-- CreateTable
CREATE TABLE "BrokerApiProfile" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "brokerAccountId" TEXT NOT NULL,
    "appName" TEXT NOT NULL DEFAULT '',
    "redirectUrl" TEXT NOT NULL DEFAULT '',
    "postbackUrl" TEXT NOT NULL DEFAULT '',
    "backupStaticIp" TEXT NOT NULL DEFAULT '',
    "notes" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BrokerApiProfile_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "BrokerApiProfile_brokerAccountId_key" ON "BrokerApiProfile"("brokerAccountId");

-- CreateIndex
CREATE INDEX "BrokerApiProfile_tenantId_idx" ON "BrokerApiProfile"("tenantId");

-- AddForeignKey
ALTER TABLE "BrokerApiProfile" ADD CONSTRAINT "BrokerApiProfile_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BrokerApiProfile" ADD CONSTRAINT "BrokerApiProfile_brokerAccountId_fkey" FOREIGN KEY ("brokerAccountId") REFERENCES "BrokerAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;

