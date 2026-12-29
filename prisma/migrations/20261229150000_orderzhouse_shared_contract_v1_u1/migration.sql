-- CreateEnum
CREATE TYPE "IntegrationGrantState" AS ENUM ('ISSUED', 'AWAITING_CONFIRMATION', 'CONSUMED', 'EXPIRED', 'SUPERSEDED', 'REVOKED');

-- CreateEnum
CREATE TYPE "IntegrationCandidateState" AS ENUM ('PENDING', 'CONFIRMED', 'CANCELLED');

-- DropForeignKey
ALTER TABLE "IntegrationActivationGrant" DROP CONSTRAINT "IntegrationActivationGrant_activationCodeId_fkey";

-- DropIndex
DROP INDEX "IntegrationActivationGrant_idempotencyKey_key";

-- DropIndex
DROP INDEX "IntegrationActivationGrant_linkRefId_courseId_idx";

-- AlterTable
ALTER TABLE "Enrollment" ADD COLUMN     "evidenceValidFrom" TIMESTAMP(3),
ADD COLUMN     "qualificationPolicyVersion" INTEGER;

-- AlterTable
ALTER TABLE "LessonProgress" ADD COLUMN     "evidenceVerifiedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "CourseQualificationPolicy" ADD COLUMN     "minLessonCoveragePercent" INTEGER NOT NULL DEFAULT 90,
ADD COLUMN     "retryCooldownHours" INTEGER NOT NULL DEFAULT 24;

-- AlterTable
ALTER TABLE "QualificationPolicyVersion" ADD COLUMN     "approvalNote" TEXT,
ADD COLUMN     "approvedById" TEXT;

-- AlterTable
ALTER TABLE "ExternalAccountLink" DROP COLUMN "endReason",
DROP COLUMN "subjectLabel",
ADD COLUMN     "confirmationOperationId" TEXT,
ADD COLUMN     "courseId" TEXT NOT NULL,
ADD COLUMN     "currentGrantId" TEXT NOT NULL,
ADD COLUMN     "endReasonCode" TEXT,
ADD COLUMN     "endedBy" TEXT,
ADD COLUMN     "enrollmentId" TEXT,
ADD COLUMN     "policyVersion" INTEGER NOT NULL;

-- AlterTable
ALTER TABLE "IntegrationActivationGrant" DROP COLUMN "idempotencyKey",
ADD COLUMN     "issuedAt" TIMESTAMP(3) NOT NULL,
ADD COLUMN     "policyVersion" INTEGER NOT NULL,
ADD COLUMN     "state" "IntegrationGrantState" NOT NULL DEFAULT 'ISSUED',
ADD COLUMN     "tokenCipher" TEXT,
ADD COLUMN     "tokenExpiresAt" TIMESTAMP(3) NOT NULL,
ADD COLUMN     "tokenHash" TEXT NOT NULL,
ALTER COLUMN "activationCodeId" DROP NOT NULL;

-- CreateTable
CREATE TABLE "QualificationAward" (
    "id" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "courseId" TEXT NOT NULL,
    "policyVersion" INTEGER NOT NULL,
    "qualifiedAt" TIMESTAMP(3) NOT NULL,
    "evidenceJson" JSONB NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "revokeReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "QualificationAward_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IntegrationLinkCandidate" (
    "id" TEXT NOT NULL,
    "linkRefId" TEXT NOT NULL,
    "grantId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "codeHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "failedAttempts" INTEGER NOT NULL DEFAULT 0,
    "state" "IntegrationCandidateState" NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "IntegrationLinkCandidate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IntegrationOperation" (
    "operationId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "linkId" TEXT NOT NULL,
    "requestHash" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "IntegrationOperation_pkey" PRIMARY KEY ("operationId")
);

-- CreateIndex
CREATE INDEX "QualificationAward_studentId_courseId_policyVersion_idx" ON "QualificationAward"("studentId", "courseId", "policyVersion");

-- CreateIndex
CREATE INDEX "IntegrationLinkCandidate_linkRefId_state_idx" ON "IntegrationLinkCandidate"("linkRefId", "state");

-- CreateIndex
CREATE UNIQUE INDEX "IntegrationActivationGrant_tokenHash_key" ON "IntegrationActivationGrant"("tokenHash");

-- CreateIndex
CREATE INDEX "IntegrationActivationGrant_linkRefId_state_idx" ON "IntegrationActivationGrant"("linkRefId", "state");

-- AddForeignKey
ALTER TABLE "IntegrationActivationGrant" ADD CONSTRAINT "IntegrationActivationGrant_activationCodeId_fkey" FOREIGN KEY ("activationCodeId") REFERENCES "ActivationCode"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IntegrationLinkCandidate" ADD CONSTRAINT "IntegrationLinkCandidate_linkRefId_fkey" FOREIGN KEY ("linkRefId") REFERENCES "ExternalAccountLink"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IntegrationLinkCandidate" ADD CONSTRAINT "IntegrationLinkCandidate_grantId_fkey" FOREIGN KEY ("grantId") REFERENCES "IntegrationActivationGrant"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Professional tracks: a restored enrollment must start a new evidence cycle, whichever code path restores it.
-- Evidence rows are kept for audit; only evidence recorded after this moment counts.
CREATE OR REPLACE FUNCTION "enrollment_evidence_reset"() RETURNS trigger AS $$
BEGIN
  IF OLD."status" = 'REVOKED' AND NEW."status" <> 'REVOKED' THEN
    NEW."evidenceValidFrom" := (now() AT TIME ZONE 'UTC');
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS "enrollment_evidence_reset" ON "Enrollment";
CREATE TRIGGER "enrollment_evidence_reset" BEFORE UPDATE OF "status" ON "Enrollment"
FOR EACH ROW EXECUTE FUNCTION "enrollment_evidence_reset"();
