-- Idempotency key for transaction creates (additive; NULLs never collide in a Postgres unique index).
ALTER TABLE "Transaction" ADD COLUMN IF NOT EXISTS "clientRequestId" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS "Transaction_userId_clientRequestId_key" ON "Transaction"("userId", "clientRequestId");
