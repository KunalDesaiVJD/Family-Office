-- Self-healing watchdog status (deploy/windows/watchdog.ps1) shown in Admin Settings.
CREATE TABLE "ServiceHealth" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "component" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "detail" TEXT,
    "checkedAt" TIMESTAMP(3) NOT NULL,
    "changedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ServiceHealth_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ServiceHealth_tenantId_component_key" ON "ServiceHealth"("tenantId", "component");
ALTER TABLE "ServiceHealth" ADD CONSTRAINT "ServiceHealth_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "ServiceHealthEvent" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "component" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "detail" TEXT,
    "commit" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ServiceHealthEvent_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ServiceHealthEvent_tenantId_createdAt_idx" ON "ServiceHealthEvent"("tenantId", "createdAt");
ALTER TABLE "ServiceHealthEvent" ADD CONSTRAINT "ServiceHealthEvent_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
