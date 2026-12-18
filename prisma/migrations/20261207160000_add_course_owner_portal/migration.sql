-- Additive course-owner portal. Does not rewrite existing payments, enrollments, or referral rows.

CREATE TYPE "CourseOwnerStatus" AS ENUM ('ACTIVE', 'SUSPENDED', 'REVOKED');
CREATE TYPE "CourseOwnerSourceChannel" AS ENUM ('COMPANY_SOURCED', 'OWNER_SOURCED', 'UNKNOWN');
CREATE TYPE "CourseOwnerAllocationKind" AS ENUM ('SALE', 'REFUND');
CREATE TYPE "CourseOwnerEarningsBasis" AS ENUM ('GROSS_COLLECTED', 'ESTIMATED_LIST_PRICE');
CREATE TYPE "CourseOwnerLedgerStatus" AS ENUM ('OUTSTANDING', 'SETTLED', 'HISTORICAL_UNVERIFIED', 'VOID');

CREATE TABLE "CourseOwnerProfile" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "status" "CourseOwnerStatus" NOT NULL DEFAULT 'ACTIVE',
    "promotedById" TEXT NOT NULL,
    "statusReason" TEXT,
    "promotedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "suspendedAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "CourseOwnerProfile_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "CourseOwnerProfile_userId_key" ON "CourseOwnerProfile"("userId");

CREATE TABLE "CourseOwnerAssignment" (
    "id" TEXT NOT NULL,
    "profileId" TEXT NOT NULL,
    "courseId" TEXT NOT NULL,
    "assignedById" TEXT NOT NULL,
    "assignedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "unassignedAt" TIMESTAMP(3),
    "unassignedById" TEXT,
    "reason" TEXT,
    CONSTRAINT "CourseOwnerAssignment_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "CourseOwnerAssignment_profileId_unassignedAt_idx" ON "CourseOwnerAssignment"("profileId", "unassignedAt");
CREATE INDEX "CourseOwnerAssignment_courseId_unassignedAt_idx" ON "CourseOwnerAssignment"("courseId", "unassignedAt");

CREATE TABLE "CourseOwnerAgreement" (
    "id" TEXT NOT NULL,
    "profileId" TEXT NOT NULL,
    "courseId" TEXT,
    "companySourcedOwnerRate" DECIMAL(8,6) NOT NULL,
    "ownerSourcedOwnerRate" DECIMAL(8,6) NOT NULL,
    "effectiveFrom" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdById" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "supersededAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CourseOwnerAgreement_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "CourseOwnerAgreement_profileId_courseId_effectiveFrom_idx" ON "CourseOwnerAgreement"("profileId", "courseId", "effectiveFrom");

CREATE TABLE "CourseOwnerReferralLink" (
    "id" TEXT NOT NULL,
    "profileId" TEXT NOT NULL,
    "courseId" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CourseOwnerReferralLink_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "CourseOwnerReferralLink_token_key" ON "CourseOwnerReferralLink"("token");
CREATE UNIQUE INDEX "CourseOwnerReferralLink_profileId_courseId_key" ON "CourseOwnerReferralLink"("profileId", "courseId");
CREATE INDEX "CourseOwnerReferralLink_courseId_idx" ON "CourseOwnerReferralLink"("courseId");

CREATE TABLE "CourseOwnerAttribution" (
    "id" TEXT NOT NULL,
    "linkId" TEXT NOT NULL,
    "profileId" TEXT NOT NULL,
    "courseId" TEXT NOT NULL,
    "visitorKey" TEXT NOT NULL,
    "userId" TEXT,
    "capturedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "CourseOwnerAttribution_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "CourseOwnerAttribution_visitorKey_courseId_expiresAt_idx" ON "CourseOwnerAttribution"("visitorKey", "courseId", "expiresAt");
CREATE INDEX "CourseOwnerAttribution_userId_courseId_expiresAt_idx" ON "CourseOwnerAttribution"("userId", "courseId", "expiresAt");

ALTER TABLE "PaymentRequest" ADD COLUMN "courseOwnerAttributionId" TEXT;

CREATE UNIQUE INDEX "PaymentRequest_courseOwnerAttributionId_key" ON "PaymentRequest"("courseOwnerAttributionId");

CREATE TABLE "CourseOwnerAllocation" (
    "id" TEXT NOT NULL,
    "profileId" TEXT NOT NULL,
    "courseId" TEXT NOT NULL,
    "kind" "CourseOwnerAllocationKind" NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "paymentRequestId" TEXT,
    "appleIapPurchaseId" TEXT,
    "refundOfAllocationId" TEXT,
    "sourceChannel" "CourseOwnerSourceChannel" NOT NULL,
    "paymentChannel" TEXT NOT NULL,
    "revenueAmount" DECIMAL(12,3) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'JOD',
    "companySourcedOwnerRate" DECIMAL(8,6),
    "ownerSourcedOwnerRate" DECIMAL(8,6),
    "ownerRate" DECIMAL(8,6),
    "companyRate" DECIMAL(8,6),
    "ownerAmount" DECIMAL(12,3),
    "companyAmount" DECIMAL(12,3),
    "settledAmount" DECIMAL(12,3) NOT NULL DEFAULT 0,
    "earningsBasis" "CourseOwnerEarningsBasis" NOT NULL,
    "proceedsVerified" BOOLEAN NOT NULL DEFAULT false,
    "agreementId" TEXT,
    "attributionId" TEXT,
    "ledgerStatus" "CourseOwnerLedgerStatus" NOT NULL,
    "attributionReason" TEXT NOT NULL,
    "note" TEXT,
    "occurredAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CourseOwnerAllocation_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "CourseOwnerAllocation_idempotencyKey_key" ON "CourseOwnerAllocation"("idempotencyKey");
CREATE INDEX "CourseOwnerAllocation_profileId_courseId_occurredAt_idx" ON "CourseOwnerAllocation"("profileId", "courseId", "occurredAt");
CREATE INDEX "CourseOwnerAllocation_paymentRequestId_idx" ON "CourseOwnerAllocation"("paymentRequestId");
CREATE INDEX "CourseOwnerAllocation_appleIapPurchaseId_idx" ON "CourseOwnerAllocation"("appleIapPurchaseId");
CREATE INDEX "CourseOwnerAllocation_ledgerStatus_idx" ON "CourseOwnerAllocation"("ledgerStatus");

CREATE TABLE "CourseOwnerAttributionCorrection" (
    "id" TEXT NOT NULL,
    "allocationId" TEXT NOT NULL,
    "previousChannel" "CourseOwnerSourceChannel" NOT NULL,
    "nextChannel" "CourseOwnerSourceChannel" NOT NULL,
    "previousOwnerAmount" DECIMAL(12,3),
    "nextOwnerAmount" DECIMAL(12,3),
    "evidence" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CourseOwnerAttributionCorrection_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "CourseOwnerAttributionCorrection_allocationId_createdAt_idx" ON "CourseOwnerAttributionCorrection"("allocationId", "createdAt");

CREATE TABLE "CourseOwnerSettlement" (
    "id" TEXT NOT NULL,
    "profileId" TEXT NOT NULL,
    "amount" DECIMAL(12,3) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'JOD',
    "note" TEXT NOT NULL,
    "evidence" TEXT NOT NULL,
    "recordedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CourseOwnerSettlement_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "CourseOwnerSettlement_profileId_createdAt_idx" ON "CourseOwnerSettlement"("profileId", "createdAt");

CREATE TABLE "CourseOwnerSettlementLine" (
    "id" TEXT NOT NULL,
    "settlementId" TEXT NOT NULL,
    "allocationId" TEXT NOT NULL,
    "amount" DECIMAL(12,3) NOT NULL,
    CONSTRAINT "CourseOwnerSettlementLine_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "CourseOwnerSettlementLine_settlementId_idx" ON "CourseOwnerSettlementLine"("settlementId");
CREATE INDEX "CourseOwnerSettlementLine_allocationId_idx" ON "CourseOwnerSettlementLine"("allocationId");

ALTER TABLE "CourseOwnerProfile" ADD CONSTRAINT "CourseOwnerProfile_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CourseOwnerProfile" ADD CONSTRAINT "CourseOwnerProfile_promotedById_fkey" FOREIGN KEY ("promotedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "CourseOwnerAssignment" ADD CONSTRAINT "CourseOwnerAssignment_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "CourseOwnerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CourseOwnerAssignment" ADD CONSTRAINT "CourseOwnerAssignment_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "Course"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CourseOwnerAssignment" ADD CONSTRAINT "CourseOwnerAssignment_assignedById_fkey" FOREIGN KEY ("assignedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CourseOwnerAssignment" ADD CONSTRAINT "CourseOwnerAssignment_unassignedById_fkey" FOREIGN KEY ("unassignedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "CourseOwnerAgreement" ADD CONSTRAINT "CourseOwnerAgreement_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "CourseOwnerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CourseOwnerAgreement" ADD CONSTRAINT "CourseOwnerAgreement_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "Course"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CourseOwnerAgreement" ADD CONSTRAINT "CourseOwnerAgreement_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "CourseOwnerReferralLink" ADD CONSTRAINT "CourseOwnerReferralLink_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "CourseOwnerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CourseOwnerReferralLink" ADD CONSTRAINT "CourseOwnerReferralLink_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "Course"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CourseOwnerReferralLink" ADD CONSTRAINT "CourseOwnerReferralLink_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "CourseOwnerAttribution" ADD CONSTRAINT "CourseOwnerAttribution_linkId_fkey" FOREIGN KEY ("linkId") REFERENCES "CourseOwnerReferralLink"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CourseOwnerAttribution" ADD CONSTRAINT "CourseOwnerAttribution_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "CourseOwnerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CourseOwnerAttribution" ADD CONSTRAINT "CourseOwnerAttribution_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "Course"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CourseOwnerAttribution" ADD CONSTRAINT "CourseOwnerAttribution_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "PaymentRequest" ADD CONSTRAINT "PaymentRequest_courseOwnerAttributionId_fkey" FOREIGN KEY ("courseOwnerAttributionId") REFERENCES "CourseOwnerAttribution"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "CourseOwnerAllocation" ADD CONSTRAINT "CourseOwnerAllocation_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "CourseOwnerProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CourseOwnerAllocation" ADD CONSTRAINT "CourseOwnerAllocation_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "Course"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CourseOwnerAllocation" ADD CONSTRAINT "CourseOwnerAllocation_agreementId_fkey" FOREIGN KEY ("agreementId") REFERENCES "CourseOwnerAgreement"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "CourseOwnerAllocation" ADD CONSTRAINT "CourseOwnerAllocation_paymentRequestId_fkey" FOREIGN KEY ("paymentRequestId") REFERENCES "PaymentRequest"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CourseOwnerAllocation" ADD CONSTRAINT "CourseOwnerAllocation_appleIapPurchaseId_fkey" FOREIGN KEY ("appleIapPurchaseId") REFERENCES "AppleIapPurchase"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CourseOwnerAllocation" ADD CONSTRAINT "CourseOwnerAllocation_refundOfAllocationId_fkey" FOREIGN KEY ("refundOfAllocationId") REFERENCES "CourseOwnerAllocation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "CourseOwnerAttributionCorrection" ADD CONSTRAINT "CourseOwnerAttributionCorrection_allocationId_fkey" FOREIGN KEY ("allocationId") REFERENCES "CourseOwnerAllocation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CourseOwnerAttributionCorrection" ADD CONSTRAINT "CourseOwnerAttributionCorrection_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "CourseOwnerSettlement" ADD CONSTRAINT "CourseOwnerSettlement_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "CourseOwnerProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CourseOwnerSettlement" ADD CONSTRAINT "CourseOwnerSettlement_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "CourseOwnerSettlementLine" ADD CONSTRAINT "CourseOwnerSettlementLine_settlementId_fkey" FOREIGN KEY ("settlementId") REFERENCES "CourseOwnerSettlement"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CourseOwnerSettlementLine" ADD CONSTRAINT "CourseOwnerSettlementLine_allocationId_fkey" FOREIGN KEY ("allocationId") REFERENCES "CourseOwnerAllocation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
