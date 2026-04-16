-- AlterTable
ALTER TABLE "BridgeProject" ADD COLUMN     "messageTemplateKey" TEXT NOT NULL DEFAULT 'energetic';

-- AlterTable
ALTER TABLE "TaskTracking" ADD COLUMN     "messageTemplateKey" TEXT NOT NULL DEFAULT 'energetic';
