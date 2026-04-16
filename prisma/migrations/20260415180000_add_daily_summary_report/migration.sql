ALTER TABLE "BridgeProject"
ADD COLUMN IF NOT EXISTS "dailyReportEnabled" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS "DailySummaryReportLog" (
  "id" TEXT NOT NULL,
  "projectId" TEXT NOT NULL,
  "reportDate" TEXT NOT NULL,
  "triggerMode" TEXT NOT NULL,
  "payload" JSONB NOT NULL,
  "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "DailySummaryReportLog_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "DailySummaryReportLog_projectId_reportDate_key"
ON "DailySummaryReportLog"("projectId", "reportDate");

CREATE INDEX IF NOT EXISTS "DailySummaryReportLog_reportDate_idx"
ON "DailySummaryReportLog"("reportDate");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM information_schema.table_constraints
    WHERE constraint_name = 'DailySummaryReportLog_projectId_fkey'
      AND table_name = 'DailySummaryReportLog'
  ) THEN
    ALTER TABLE "DailySummaryReportLog"
    ADD CONSTRAINT "DailySummaryReportLog_projectId_fkey"
    FOREIGN KEY ("projectId") REFERENCES "BridgeProject"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
