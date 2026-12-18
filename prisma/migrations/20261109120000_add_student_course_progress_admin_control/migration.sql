-- Additive: Super Admin student course progress control
-- - Track admin-created lesson completions for safe revert
-- - Narrow final-assessment access override on Enrollment (no certificate auto-issue)

ALTER TABLE "LessonProgress" ADD COLUMN "adminCompleted" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "LessonProgress" ADD COLUMN "adminCompletedById" TEXT;

ALTER TABLE "Enrollment" ADD COLUMN "finalAssessmentAccessOverrideAt" TIMESTAMP(3);
ALTER TABLE "Enrollment" ADD COLUMN "finalAssessmentAccessOverrideById" TEXT;
ALTER TABLE "Enrollment" ADD COLUMN "finalAssessmentAccessOverrideReason" TEXT;

ALTER TABLE "LessonProgress" ADD CONSTRAINT "LessonProgress_adminCompletedById_fkey" FOREIGN KEY ("adminCompletedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Enrollment" ADD CONSTRAINT "Enrollment_finalAssessmentAccessOverrideById_fkey" FOREIGN KEY ("finalAssessmentAccessOverrideById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
