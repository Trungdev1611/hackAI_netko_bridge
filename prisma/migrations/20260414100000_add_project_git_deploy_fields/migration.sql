-- Extend BridgeProject for deploy-report integration.
ALTER TABLE "BridgeProject"
  ADD COLUMN IF NOT EXISTS "githubRepo" TEXT,
  ADD COLUMN IF NOT EXISTS "gitlabProjectPath" TEXT,
  ADD COLUMN IF NOT EXISTS "reportRootMessageId" TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS "BridgeProject_githubRepo_key" ON "BridgeProject"("githubRepo");
CREATE UNIQUE INDEX IF NOT EXISTS "BridgeProject_gitlabProjectPath_key" ON "BridgeProject"("gitlabProjectPath");
CREATE UNIQUE INDEX IF NOT EXISTS "BridgeProject_teamId_channelId_key" ON "BridgeProject"("teamId", "channelId");
