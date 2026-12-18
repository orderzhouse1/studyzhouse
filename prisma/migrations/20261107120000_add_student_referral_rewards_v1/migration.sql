-- Additive only: student referral rewards (Phase 1).
-- Does not alter existing payment amounts, enrollments, or Apple IAP tables beyond nullable PaymentRequest fields.

CREATE TYPE "ReferralCommissionStatus" AS ENUM ('PENDING', 'AVAILABLE', 'PAID', 'REVERSED', 'FROZEN');
CREATE TYPE "ReferralWithdrawalStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'PAID', 'CANCELLED');
CREATE TYPE "ReferralAttributionSource" AS ENUM ('LINK', 'CHECKOUT_CODE', 'COOKIE');

CREATE TABLE "StudentReferralProfile" (
    "id" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "StudentReferralProfile_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "StudentReferralProfile_studentId_key" ON "StudentReferralProfile"("studentId");
CREATE UNIQUE INDEX "StudentReferralProfile_code_key" ON "StudentReferralProfile"("code");
CREATE INDEX "StudentReferralProfile_code_idx" ON "StudentReferralProfile"("code");

CREATE TABLE "CourseReferralLink" (
    "id" TEXT NOT NULL,
    "referrerId" TEXT NOT NULL,
    "courseId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "CourseReferralLink_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "CourseReferralLink_code_key" ON "CourseReferralLink"("code");
CREATE UNIQUE INDEX "CourseReferralLink_referrerId_courseId_key" ON "CourseReferralLink"("referrerId", "courseId");
CREATE INDEX "CourseReferralLink_courseId_idx" ON "CourseReferralLink"("courseId");
CREATE INDEX "CourseReferralLink_code_idx" ON "CourseReferralLink"("code");

CREATE TABLE "ReferralAttribution" (
    "id" TEXT NOT NULL,
    "courseId" TEXT NOT NULL,
    "referrerId" TEXT NOT NULL,
    "linkId" TEXT,
    "codeUsed" TEXT NOT NULL,
    "referredUserId" TEXT,
    "visitorKey" TEXT,
    "source" "ReferralAttributionSource" NOT NULL DEFAULT 'LINK',
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "consumedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ReferralAttribution_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ReferralAttribution_courseId_referredUserId_idx" ON "ReferralAttribution"("courseId", "referredUserId");
CREATE INDEX "ReferralAttribution_courseId_visitorKey_idx" ON "ReferralAttribution"("courseId", "visitorKey");
CREATE INDEX "ReferralAttribution_referrerId_idx" ON "ReferralAttribution"("referrerId");
CREATE INDEX "ReferralAttribution_expiresAt_idx" ON "ReferralAttribution"("expiresAt");
CREATE INDEX "ReferralAttribution_codeUsed_idx" ON "ReferralAttribution"("codeUsed");

CREATE TABLE "ReferralWithdrawalRequest" (
    "id" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "amount" DECIMAL(18,6) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'JOD',
    "status" "ReferralWithdrawalStatus" NOT NULL DEFAULT 'PENDING',
    "payoutMethod" TEXT,
    "payoutDetails" TEXT,
    "studentNote" TEXT,
    "adminNote" TEXT,
    "rejectionReason" TEXT,
    "reviewedById" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "paidAt" TIMESTAMP(3),
    "payoutReference" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ReferralWithdrawalRequest_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ReferralWithdrawalRequest_studentId_status_idx" ON "ReferralWithdrawalRequest"("studentId", "status");
CREATE INDEX "ReferralWithdrawalRequest_status_createdAt_idx" ON "ReferralWithdrawalRequest"("status", "createdAt");

CREATE TABLE "ReferralCommission" (
    "id" TEXT NOT NULL,
    "referrerId" TEXT NOT NULL,
    "buyerId" TEXT NOT NULL,
    "courseId" TEXT NOT NULL,
    "paymentRequestId" TEXT NOT NULL,
    "attributionId" TEXT,
    "enrollmentId" TEXT,
    "baseAmount" DECIMAL(18,6) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'JOD',
    "rateApplied" DECIMAL(8,6) NOT NULL,
    "commissionAmount" DECIMAL(18,6) NOT NULL,
    "remainingAmount" DECIMAL(18,6) NOT NULL,
    "status" "ReferralCommissionStatus" NOT NULL DEFAULT 'PENDING',
    "availableAt" TIMESTAMP(3) NOT NULL,
    "paidAt" TIMESTAMP(3),
    "reversedAt" TIMESTAMP(3),
    "reverseReason" TEXT,
    "withdrawalRequestId" TEXT,
    "suspiciousFlag" BOOLEAN NOT NULL DEFAULT false,
    "suspiciousNote" TEXT,
    "metadataJson" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ReferralCommission_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ReferralCommission_paymentRequestId_key" ON "ReferralCommission"("paymentRequestId");
CREATE UNIQUE INDEX "ReferralCommission_attributionId_key" ON "ReferralCommission"("attributionId");
CREATE INDEX "ReferralCommission_referrerId_status_idx" ON "ReferralCommission"("referrerId", "status");
CREATE INDEX "ReferralCommission_courseId_idx" ON "ReferralCommission"("courseId");
CREATE INDEX "ReferralCommission_status_availableAt_idx" ON "ReferralCommission"("status", "availableAt");
CREATE INDEX "ReferralCommission_buyerId_idx" ON "ReferralCommission"("buyerId");

CREATE TABLE "ReferralCommissionEvent" (
    "id" TEXT NOT NULL,
    "commissionId" TEXT NOT NULL,
    "fromStatus" "ReferralCommissionStatus",
    "toStatus" "ReferralCommissionStatus" NOT NULL,
    "amountDelta" DECIMAL(18,6),
    "reason" TEXT,
    "actorId" TEXT,
    "metadataJson" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ReferralCommissionEvent_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ReferralCommissionEvent_commissionId_createdAt_idx" ON "ReferralCommissionEvent"("commissionId", "createdAt");

CREATE TABLE "CourseReferralConfig" (
    "id" TEXT NOT NULL,
    "courseId" TEXT NOT NULL,
    "isEligible" BOOLEAN NOT NULL DEFAULT false,
    "commissionRate" DECIMAL(8,6),
    "maxCommissionRate" DECIMAL(8,6),
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "CourseReferralConfig_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "CourseReferralConfig_courseId_key" ON "CourseReferralConfig"("courseId");

ALTER TABLE "PaymentRequest" ADD COLUMN "referralCode" TEXT;
ALTER TABLE "PaymentRequest" ADD COLUMN "referralAttributionId" TEXT;
CREATE UNIQUE INDEX "PaymentRequest_referralAttributionId_key" ON "PaymentRequest"("referralAttributionId");
CREATE INDEX "PaymentRequest_referralCode_idx" ON "PaymentRequest"("referralCode");

ALTER TABLE "StudentReferralProfile" ADD CONSTRAINT "StudentReferralProfile_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CourseReferralLink" ADD CONSTRAINT "CourseReferralLink_referrerId_fkey" FOREIGN KEY ("referrerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CourseReferralLink" ADD CONSTRAINT "CourseReferralLink_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "Course"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ReferralAttribution" ADD CONSTRAINT "ReferralAttribution_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "Course"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ReferralAttribution" ADD CONSTRAINT "ReferralAttribution_referrerId_fkey" FOREIGN KEY ("referrerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ReferralAttribution" ADD CONSTRAINT "ReferralAttribution_referredUserId_fkey" FOREIGN KEY ("referredUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ReferralWithdrawalRequest" ADD CONSTRAINT "ReferralWithdrawalRequest_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ReferralWithdrawalRequest" ADD CONSTRAINT "ReferralWithdrawalRequest_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ReferralCommission" ADD CONSTRAINT "ReferralCommission_referrerId_fkey" FOREIGN KEY ("referrerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ReferralCommission" ADD CONSTRAINT "ReferralCommission_buyerId_fkey" FOREIGN KEY ("buyerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ReferralCommission" ADD CONSTRAINT "ReferralCommission_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "Course"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ReferralCommission" ADD CONSTRAINT "ReferralCommission_paymentRequestId_fkey" FOREIGN KEY ("paymentRequestId") REFERENCES "PaymentRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ReferralCommission" ADD CONSTRAINT "ReferralCommission_attributionId_fkey" FOREIGN KEY ("attributionId") REFERENCES "ReferralAttribution"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ReferralCommission" ADD CONSTRAINT "ReferralCommission_withdrawalRequestId_fkey" FOREIGN KEY ("withdrawalRequestId") REFERENCES "ReferralWithdrawalRequest"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ReferralCommissionEvent" ADD CONSTRAINT "ReferralCommissionEvent_commissionId_fkey" FOREIGN KEY ("commissionId") REFERENCES "ReferralCommission"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CourseReferralConfig" ADD CONSTRAINT "CourseReferralConfig_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "Course"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CourseReferralConfig" ADD CONSTRAINT "CourseReferralConfig_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "PaymentRequest" ADD CONSTRAINT "PaymentRequest_referralAttributionId_fkey" FOREIGN KEY ("referralAttributionId") REFERENCES "ReferralAttribution"("id") ON DELETE SET NULL ON UPDATE CASCADE;
