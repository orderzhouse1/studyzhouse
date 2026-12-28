-- CreateEnum
CREATE TYPE "AssessmentGradingSource" AS ENUM ('AUTO', 'ADMIN_OVERRIDE');

-- CreateEnum
CREATE TYPE "ExternalLinkStatus" AS ENUM ('PENDING', 'ACTIVE', 'ENDED');

-- CreateEnum
CREATE TYPE "IntegrationDeliveryStatus" AS ENUM ('PENDING', 'DELIVERED', 'DEAD');

-- AlterEnum
ALTER TYPE "PracticalSubmissionStatus" ADD VALUE 'RESUBMISSION_REQUIRED';

-- AlterTable
ALTER TABLE "AssessmentAttempt" ADD COLUMN     "gradingSource" "AssessmentGradingSource" NOT NULL DEFAULT 'AUTO';

-- AlterTable
ALTER TABLE "CourseQualificationPolicy" ADD COLUMN     "professionalTrack" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "requireAllRequiredLessons" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "QualificationPolicyVersion" (
    "id" TEXT NOT NULL,
    "courseId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "requirementsHash" TEXT NOT NULL,
    "requirementsJson" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "QualificationPolicyVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExternalAccountLink" (
    "id" TEXT NOT NULL,
    "provider" TEXT NOT NULL DEFAULT 'ORDERZHOUSE',
    "linkId" TEXT NOT NULL,
    "subjectId" TEXT NOT NULL,
    "subjectLabel" TEXT,
    "studentId" TEXT,
    "status" "ExternalLinkStatus" NOT NULL DEFAULT 'PENDING',
    "activeSubjectKey" TEXT,
    "activeStudentKey" TEXT,
    "confirmedAt" TIMESTAMP(3),
    "endedAt" TIMESTAMP(3),
    "endReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ExternalAccountLink_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IntegrationActivationGrant" (
    "id" TEXT NOT NULL,
    "linkRefId" TEXT NOT NULL,
    "courseId" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "requestHash" TEXT NOT NULL,
    "activationCodeId" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "consumedAt" TIMESTAMP(3),
    "outcome" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "IntegrationActivationGrant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IntegrationQualificationEvent" (
    "id" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "linkRefId" TEXT NOT NULL,
    "courseId" TEXT NOT NULL,
    "revision" INTEGER NOT NULL,
    "stateHash" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "status" "IntegrationDeliveryStatus" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lockedAt" TIMESTAMP(3),
    "lockedBy" TEXT,
    "lastError" TEXT,
    "deliveredAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "IntegrationQualificationEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IntegrationNonce" (
    "key" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "IntegrationNonce_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE UNIQUE INDEX "QualificationPolicyVersion_courseId_version_key" ON "QualificationPolicyVersion"("courseId", "version");

-- CreateIndex
CREATE UNIQUE INDEX "ExternalAccountLink_linkId_key" ON "ExternalAccountLink"("linkId");

-- CreateIndex
CREATE UNIQUE INDEX "ExternalAccountLink_activeSubjectKey_key" ON "ExternalAccountLink"("activeSubjectKey");

-- CreateIndex
CREATE UNIQUE INDEX "ExternalAccountLink_activeStudentKey_key" ON "ExternalAccountLink"("activeStudentKey");

-- CreateIndex
CREATE INDEX "ExternalAccountLink_subjectId_idx" ON "ExternalAccountLink"("subjectId");

-- CreateIndex
CREATE INDEX "ExternalAccountLink_studentId_status_idx" ON "ExternalAccountLink"("studentId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "IntegrationActivationGrant_idempotencyKey_key" ON "IntegrationActivationGrant"("idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "IntegrationActivationGrant_activationCodeId_key" ON "IntegrationActivationGrant"("activationCodeId");

-- CreateIndex
CREATE INDEX "IntegrationActivationGrant_linkRefId_courseId_idx" ON "IntegrationActivationGrant"("linkRefId", "courseId");

-- CreateIndex
CREATE UNIQUE INDEX "IntegrationQualificationEvent_eventId_key" ON "IntegrationQualificationEvent"("eventId");

-- CreateIndex
CREATE INDEX "IntegrationQualificationEvent_status_nextAttemptAt_idx" ON "IntegrationQualificationEvent"("status", "nextAttemptAt");

-- CreateIndex
CREATE UNIQUE INDEX "IntegrationQualificationEvent_linkRefId_courseId_revision_key" ON "IntegrationQualificationEvent"("linkRefId", "courseId", "revision");

-- CreateIndex
CREATE INDEX "IntegrationNonce_expiresAt_idx" ON "IntegrationNonce"("expiresAt");

-- AddForeignKey
ALTER TABLE "IntegrationActivationGrant" ADD CONSTRAINT "IntegrationActivationGrant_linkRefId_fkey" FOREIGN KEY ("linkRefId") REFERENCES "ExternalAccountLink"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IntegrationActivationGrant" ADD CONSTRAINT "IntegrationActivationGrant_activationCodeId_fkey" FOREIGN KEY ("activationCodeId") REFERENCES "ActivationCode"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IntegrationQualificationEvent" ADD CONSTRAINT "IntegrationQualificationEvent_linkRefId_fkey" FOREIGN KEY ("linkRefId") REFERENCES "ExternalAccountLink"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Backfill the new column only: attempts a super admin marked as passed were not graded by the engine.
UPDATE "AssessmentAttempt" a SET "gradingSource" = 'ADMIN_OVERRIDE'
FROM "AuditLog" l
WHERE l."entityType" = 'AssessmentAttempt' AND l."entityId" = a."id"
  AND l."action" IN ('ASSESSMENT_ATTEMPT_OVERRIDE_MARK_PASSED', 'ASSESSMENT_ATTEMPT_OVERRIDE_MARK_COURSE_COMPLETED');
