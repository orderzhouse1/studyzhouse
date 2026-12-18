-- Additive: Gemini AI assessment evaluation (advisory scores).
-- Does not alter existing submission/certificate/completion behavior.

CREATE TYPE "AssessmentAiEvaluationStatus" AS ENUM (
  'PENDING',
  'RUNNING',
  'COMPLETED',
  'FAILED',
  'OUTDATED'
);

ALTER TABLE "Assessment"
  ADD COLUMN IF NOT EXISTS "geminiEvaluationEnabled" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "geminiMaxEvaluationsPerStudent" INTEGER NOT NULL DEFAULT 2;

CREATE TABLE IF NOT EXISTS "AssessmentAiEvaluation" (
  "id" TEXT NOT NULL,
  "assessmentId" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "submissionId" TEXT,
  "answerVersionHash" TEXT NOT NULL,
  "rubricVersionHash" TEXT NOT NULL,
  "idempotencyKey" TEXT,
  "provider" TEXT NOT NULL DEFAULT 'gemini',
  "model" TEXT NOT NULL,
  "status" "AssessmentAiEvaluationStatus" NOT NULL DEFAULT 'PENDING',
  "structuredResult" JSONB,
  "renderedFeedback" TEXT,
  "score" DECIMAL(6,2),
  "maxScore" DECIMAL(6,2),
  "tokenUsageInput" INTEGER,
  "tokenUsageOutput" INTEGER,
  "tokenUsageTotal" INTEGER,
  "estimatedCostUsd" DECIMAL(10,6),
  "processingTimeMs" INTEGER,
  "errorCode" TEXT,
  "errorMessage" TEXT,
  "overrideScore" DECIMAL(6,2),
  "overrideNotes" TEXT,
  "overrideById" TEXT,
  "overrideAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "completedAt" TIMESTAMP(3),
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "AssessmentAiEvaluation_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "AssessmentAiEvaluation_assessmentId_studentId_idempotencyKey_key"
  ON "AssessmentAiEvaluation"("assessmentId", "studentId", "idempotencyKey");

CREATE INDEX IF NOT EXISTS "AssessmentAiEvaluation_assessmentId_studentId_status_idx"
  ON "AssessmentAiEvaluation"("assessmentId", "studentId", "status");

CREATE INDEX IF NOT EXISTS "AssessmentAiEvaluation_studentId_idx"
  ON "AssessmentAiEvaluation"("studentId");

CREATE INDEX IF NOT EXISTS "AssessmentAiEvaluation_submissionId_idx"
  ON "AssessmentAiEvaluation"("submissionId");

CREATE INDEX IF NOT EXISTS "AssessmentAiEvaluation_createdAt_idx"
  ON "AssessmentAiEvaluation"("createdAt");

CREATE INDEX IF NOT EXISTS "AssessmentAiEvaluation_status_idx"
  ON "AssessmentAiEvaluation"("status");

ALTER TABLE "AssessmentAiEvaluation"
  ADD CONSTRAINT "AssessmentAiEvaluation_assessmentId_fkey"
  FOREIGN KEY ("assessmentId") REFERENCES "Assessment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "AssessmentAiEvaluation"
  ADD CONSTRAINT "AssessmentAiEvaluation_studentId_fkey"
  FOREIGN KEY ("studentId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "AssessmentAiEvaluation"
  ADD CONSTRAINT "AssessmentAiEvaluation_submissionId_fkey"
  FOREIGN KEY ("submissionId") REFERENCES "AssessmentSubmission"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "AssessmentAiEvaluation"
  ADD CONSTRAINT "AssessmentAiEvaluation_overrideById_fkey"
  FOREIGN KEY ("overrideById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
