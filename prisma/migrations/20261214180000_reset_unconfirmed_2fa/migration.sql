-- 2FA set-up used to be saved before the user confirmed a code, so an
-- abandoned set-up left the user asked for a code they never had. Clear the
-- seed of every user who has never completed a 2FA sign-in; their next
-- sign-in shows the QR set-up again.
UPDATE "UserCredential" uc
SET "totpSecretEnc" = NULL, "totpEnabledAt" = NULL
WHERE NOT EXISTS (
  SELECT 1 FROM "UserSession" s WHERE s."userId" = uc."userId" AND s."mfaPassed" = true
);
