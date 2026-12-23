-- Course discounts. "Course"."price" stays the original list price; the amount
-- due is always derived from it on the server.
ALTER TABLE "Course"
  ADD COLUMN "discountEnabled" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "discountPercent" DECIMAL(5,2);

ALTER TABLE "Course"
  ADD CONSTRAINT "Course_discountPercent_range"
    CHECK ("discountPercent" IS NULL OR ("discountPercent" > 0 AND "discountPercent" < 100)),
  ADD CONSTRAINT "Course_discountEnabled_requires_percent"
    CHECK (NOT "discountEnabled" OR "discountPercent" IS NOT NULL);

-- Pricing snapshot at submission. NULL on requests that predate discounts.
ALTER TABLE "PaymentRequest"
  ADD COLUMN "listPrice" DECIMAL(12,2),
  ADD COLUMN "discountPercent" DECIMAL(5,2);
