-- CreateTable
CREATE TABLE "UserMapping" (
    "nickname" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "microsoftId" TEXT,
    "displayName" TEXT,
    "source" TEXT NOT NULL DEFAULT 'guess_only',
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UserMapping_pkey" PRIMARY KEY ("nickname")
);

-- Migrate from NicknameUser (bảng từ migration init), bỏ qua nếu không có
DO $$
BEGIN
  IF to_regclass('public."NicknameUser"') IS NOT NULL THEN
    INSERT INTO "UserMapping" ("nickname", "email", "microsoftId", "displayName", "source", "updatedAt")
    SELECT "nickname", "email", "graphUserId", "displayName", "source", "updatedAt" FROM "NicknameUser";
    DROP TABLE "NicknameUser";
  END IF;
END $$;

-- CreateTable
CREATE TABLE "TaskTracking" (
    "screenName" TEXT NOT NULL,
    "messageId" TEXT NOT NULL,
    "channelId" TEXT NOT NULL,
    "teamId" TEXT NOT NULL,
    "driveId" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "worksheetName" TEXT NOT NULL,
    "resolvedTasks" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "isFinalResolved" BOOLEAN NOT NULL DEFAULT false,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TaskTracking_pkey" PRIMARY KEY ("screenName")
);
