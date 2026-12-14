-- Align document categories with the Document Vault screen.
ALTER TYPE "DocumentCategory" RENAME TO "DocumentCategory_old";
CREATE TYPE "DocumentCategory" AS ENUM (
  'ANGEL_CONTRACT_NOTE', 'ANGEL_LEDGER', 'ANGEL_TRADE_REPORT', 'ANGEL_HOLDING_REPORT',
  'CAS_STATEMENT', 'MUTUAL_FUND_STATEMENT', 'INSURANCE_POLICY', 'TALLY_EXPORT',
  'TAX_REPORT', 'OTHER'
);
ALTER TABLE "Document" ALTER COLUMN "category" TYPE "DocumentCategory" USING (
  CASE "category"::text
    WHEN 'CONTRACT_NOTE' THEN 'ANGEL_CONTRACT_NOTE'
    WHEN 'POLICY' THEN 'INSURANCE_POLICY'
    WHEN 'TAX' THEN 'TAX_REPORT'
    ELSE 'OTHER'
  END
)::"DocumentCategory";
DROP TYPE "DocumentCategory_old";

-- Relationships needed for the 11 family accounts on Angel.
ALTER TYPE "Relationship" ADD VALUE IF NOT EXISTS 'DAUGHTER_IN_LAW';
ALTER TYPE "Relationship" ADD VALUE IF NOT EXISTS 'GRANDSON';
ALTER TYPE "Relationship" ADD VALUE IF NOT EXISTS 'GRANDDAUGHTER';
ALTER TYPE "Relationship" ADD VALUE IF NOT EXISTS 'RELATIVE';
