-- Additive migration: PDF assignment delivery mode + assignment PDF fields.
-- Does NOT drop/alter existing quiz behavior. Default deliveryMode = QUIZ.
-- Do NOT apply to Production until explicitly approved.

-- CreateEnum
CREATE TYPE "AssessmentDeliveryMode" AS ENUM ('QUIZ', 'PDF_ASSIGNMENT');

-- AlterTable
ALTER TABLE "Assessment"
  ADD COLUMN "deliveryMode" "AssessmentDeliveryMode" NOT NULL DEFAULT 'QUIZ',
  ADD COLUMN "assignmentPdfPath" TEXT,
  ADD COLUMN "assignmentPdfOriginalName" TEXT,
  ADD COLUMN "assignmentPdfUploadedAt" TIMESTAMP(3),
  ADD COLUMN "assignmentPdfSize" INTEGER,
  ADD COLUMN "assignmentInstructions" TEXT,
  ADD COLUMN "selfEvaluationEnabled" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "requiresStudentConfirmation" BOOLEAN NOT NULL DEFAULT false;

-- CreateIndex
CREATE INDEX "Assessment_deliveryMode_idx" ON "Assessment"("deliveryMode");
