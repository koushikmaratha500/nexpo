-- Link a reminder to the recurring personal transaction it was created for.
ALTER TABLE "PaymentReminder" ADD COLUMN IF NOT EXISTS "sourceTransactionId" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS "PaymentReminder_sourceTransactionId_key" ON "PaymentReminder"("sourceTransactionId");
