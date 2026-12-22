-- Vehicle paperwork review: who uploaded it, who decided, and why it was not accepted.
ALTER TABLE "VehicleDocument"
  ADD COLUMN "uploadedById" TEXT,
  ADD COLUMN "reviewedById" TEXT,
  ADD COLUMN "reviewNote" TEXT,
  ADD COLUMN "reviewedAt" TIMESTAMP(3);

CREATE INDEX "VehicleDocument_status_idx" ON "VehicleDocument"("status");
