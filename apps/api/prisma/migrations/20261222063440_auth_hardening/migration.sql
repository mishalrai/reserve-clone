-- AlterTable
ALTER TABLE "User" ADD COLUMN     "mfaFailedCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "mfaLastUsedStep" INTEGER,
ADD COLUMN     "mfaLockedUntil" TIMESTAMP(3);
