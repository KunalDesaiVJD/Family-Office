-- Tax harvesting baskets: sell today, buy back from the next trading day.
ALTER TABLE "Basket" ADD COLUMN "purpose" TEXT;
ALTER TABLE "Basket" ADD COLUMN "linkedBasketId" TEXT;
ALTER TABLE "Basket" ADD COLUMN "notBefore" TIMESTAMP(3);
CREATE INDEX "Basket_tenantId_purpose_idx" ON "Basket"("tenantId", "purpose");
