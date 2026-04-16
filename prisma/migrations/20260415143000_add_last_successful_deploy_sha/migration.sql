-- Track last successful deployed SHA per bridge project
ALTER TABLE "BridgeProject"
  ADD COLUMN IF NOT EXISTS "lastSuccessfulDeploySha" TEXT;
