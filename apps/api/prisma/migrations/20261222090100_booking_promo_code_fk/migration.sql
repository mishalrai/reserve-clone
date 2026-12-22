-- The column has always held a promo code id; this makes the database say so.
-- Promo codes are never deleted (only deactivated), so no existing row can dangle; clear any
-- that somehow does rather than fail the migration.
UPDATE "Booking" b SET "promoCodeId" = NULL
WHERE b."promoCodeId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "PromoCode" p WHERE p."id" = b."promoCodeId");

-- CreateIndex
CREATE INDEX "Booking_promoCodeId_idx" ON "Booking"("promoCodeId");

-- AddForeignKey
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_promoCodeId_fkey" FOREIGN KEY ("promoCodeId") REFERENCES "PromoCode"("id") ON DELETE SET NULL ON UPDATE CASCADE;
