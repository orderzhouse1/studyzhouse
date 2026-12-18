import { randomBytes } from "node:crypto";

import type { Request, Response } from "express";
import {
  AppleIapPurchaseStatus,
  CourseOwnerLedgerStatus,
  CourseOwnerSourceChannel,
  CourseOwnerStatus,
  EnrollmentStatus,
  PaymentRequestStatus,
  Prisma,
  UserRole,
  UserStatus,
} from "@prisma/client";
import { COURSE_OWNER_PORTAL_SETTING_KEY } from "@studyhouse/shared";

import { AppError } from "../lib/AppError.js";
import {
  DEFAULT_COMPANY_SOURCED_OWNER_RATE,
  DEFAULT_OWNER_SOURCED_OWNER_RATE,
  assertOwnerRate,
  channelForNewSale,
  money,
  planSettlement,
  rateForChannel,
  selectAgreement,
  splitRevenue,
  type AgreementLike,
} from "../lib/courseOwnerPolicy.js";
import { prisma } from "../lib/prisma.js";
import { writeAuditLog } from "./audit.service.js";

const VISITOR_COOKIE = "sh_owner_visitor";

type PortalSettings = { enabled: boolean; attributionWindowDays: number };

const DEFAULT_SETTINGS: PortalSettings = {
  enabled: true,
  attributionWindowDays: 30,
};

function dec(value: Prisma.Decimal | null | undefined): string | null {
  return value == null ? null : value.toFixed(3);
}

function rateText(value: Prisma.Decimal | null | undefined): string | null {
  return value == null ? null : value.toFixed(6);
}

/** Course-owner management only. Does not grant any other super-admin capability. */
export function assertCourseOwnerManager(role: string | undefined): void {
  if (role !== UserRole.SUPER_ADMIN && role !== UserRole.ADMIN) {
    throw new AppError("FORBIDDEN", "هذه الصلاحية لمديري المنصة فقط.", 403);
  }
}

export async function getCourseOwnerPortalSettings(): Promise<PortalSettings> {
  const row = await prisma.appSetting.findUnique({
    where: { key: COURSE_OWNER_PORTAL_SETTING_KEY },
  });
  if (!row || !row.valueJson || typeof row.valueJson !== "object") {
    return DEFAULT_SETTINGS;
  }
  const raw = row.valueJson as Record<string, unknown>;
  const days =
    typeof raw.attributionWindowDays === "number" && raw.attributionWindowDays >= 1
      ? Math.floor(raw.attributionWindowDays)
      : DEFAULT_SETTINGS.attributionWindowDays;
  return {
    enabled: typeof raw.enabled === "boolean" ? raw.enabled : true,
    attributionWindowDays: Math.min(365, days),
  };
}

async function assertPortalEnabled(): Promise<PortalSettings> {
  const settings = await getCourseOwnerPortalSettings();
  if (!settings.enabled) {
    throw new AppError("FEATURE_DISABLED", "بوابة مالك الدورة متوقفة.", 403);
  }
  return settings;
}

function visitorKey(req: Request): string | null {
  const value = req.cookies?.[VISITOR_COOKIE];
  return typeof value === "string" && /^[a-f0-9]{64}$/.test(value) ? value : null;
}

function ensureVisitorKey(req: Request, res: Response, days: number): string {
  const existing = visitorKey(req);
  if (existing) return existing;
  const created = randomBytes(32).toString("hex");
  res.cookie(VISITOR_COOKIE, created, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: days * 24 * 60 * 60 * 1000,
  });
  return created;
}

export async function bindCourseOwnerVisitor(userId: string, req: Request): Promise<void> {
  const key = visitorKey(req);
  if (!key) return;
  await prisma.courseOwnerAttribution.updateMany({
    where: { visitorKey: key, userId: null },
    data: { userId },
  });
}

export async function isCourseOwnerActive(userId: string): Promise<boolean> {
  const profile = await prisma.courseOwnerProfile.findUnique({
    where: { userId },
    select: { status: true },
  });
  return profile?.status === CourseOwnerStatus.ACTIVE;
}

export async function promoteCourseOwner(input: {
  actorId: string;
  actorRole: string | undefined;
  userId: string;
  reason: string;
}): Promise<{ profileId: string }> {
  assertCourseOwnerManager(input.actorRole);
  const user = await prisma.user.findUnique({ where: { id: input.userId } });
  if (!user || user.status === UserStatus.DELETED) {
    throw new AppError("NOT_FOUND", "المستخدم غير موجود.", 404);
  }
  if (user.role !== UserRole.STUDENT) {
    throw new AppError("INVALID_ROLE", "يمكن ترقية حسابات الطلاب فقط.", 400);
  }
  const existing = await prisma.courseOwnerProfile.findUnique({
    where: { userId: user.id },
  });
  if (existing?.status === CourseOwnerStatus.ACTIVE) {
    throw new AppError("ALREADY_OWNER", "هذا الحساب مالك دورة بالفعل.", 409);
  }
  if (existing && existing.status !== CourseOwnerStatus.REVOKED) {
    throw new AppError("INVALID_STATE", "أعد تفعيل الحساب الموقوف بدل إنشاء اتفاق جديد.", 400);
  }

  const now = new Date();
  const profile = existing
    ? await prisma.courseOwnerProfile.update({
        where: { id: existing.id },
        data: {
          status: CourseOwnerStatus.ACTIVE,
          statusReason: input.reason,
          revokedAt: null,
          suspendedAt: null,
        },
      })
    : await prisma.$transaction(async (tx) => {
        const created = await tx.courseOwnerProfile.create({
          data: {
            userId: user.id,
            promotedById: input.actorId,
            statusReason: input.reason,
          },
        });
        await tx.courseOwnerAgreement.create({
          data: {
            profileId: created.id,
            courseId: null,
            companySourcedOwnerRate: money(DEFAULT_COMPANY_SOURCED_OWNER_RATE),
            ownerSourcedOwnerRate: money(DEFAULT_OWNER_SOURCED_OWNER_RATE),
            effectiveFrom: now,
            createdById: input.actorId,
            reason: input.reason,
          },
        });
        return created;
      });

  await writeAuditLog({
    actorId: input.actorId,
    action: "COURSE_OWNER_PROMOTED",
    entityType: "CourseOwnerProfile",
    entityId: profile.id,
    metadata: { userId: user.id, rolePreserved: user.role, reason: input.reason },
  });
  return { profileId: profile.id };
}

async function setOwnerStatus(input: {
  actorId: string;
  actorRole: string | undefined;
  userId: string;
  status: CourseOwnerStatus;
  reason: string;
}): Promise<void> {
  assertCourseOwnerManager(input.actorRole);
  const profile = await prisma.courseOwnerProfile.findUnique({
    where: { userId: input.userId },
  });
  if (!profile) throw new AppError("NOT_FOUND", "مالك الدورة غير موجود.", 404);
  await prisma.courseOwnerProfile.update({
    where: { id: profile.id },
    data: {
      status: input.status,
      statusReason: input.reason,
      suspendedAt: input.status === CourseOwnerStatus.SUSPENDED ? new Date() : profile.suspendedAt,
      revokedAt: input.status === CourseOwnerStatus.REVOKED ? new Date() : null,
    },
  });
  if (input.status !== CourseOwnerStatus.ACTIVE) {
    await prisma.courseOwnerReferralLink.updateMany({
      where: { profileId: profile.id, active: true },
      data: { active: false },
    });
  }
  await writeAuditLog({
    actorId: input.actorId,
    action: "COURSE_OWNER_STATUS_CHANGED",
    entityType: "CourseOwnerProfile",
    entityId: profile.id,
    beforeJson: { status: profile.status },
    afterJson: { status: input.status, reason: input.reason },
  });
}

export function suspendCourseOwner(input: {
  actorId: string;
  actorRole: string | undefined;
  userId: string;
  reason: string;
}): Promise<void> {
  return setOwnerStatus({ ...input, status: CourseOwnerStatus.SUSPENDED });
}

export function revokeCourseOwner(input: {
  actorId: string;
  actorRole: string | undefined;
  userId: string;
  reason: string;
}): Promise<void> {
  return setOwnerStatus({ ...input, status: CourseOwnerStatus.REVOKED });
}

export function reactivateCourseOwner(input: {
  actorId: string;
  actorRole: string | undefined;
  userId: string;
  reason: string;
}): Promise<void> {
  return setOwnerStatus({ ...input, status: CourseOwnerStatus.ACTIVE });
}

export async function assignCourse(input: {
  actorId: string;
  actorRole: string | undefined;
  userId: string;
  courseId: string;
  reason: string;
}): Promise<{ token: string }> {
  assertCourseOwnerManager(input.actorRole);
  const profile = await prisma.courseOwnerProfile.findUnique({
    where: { userId: input.userId },
  });
  if (!profile || profile.status === CourseOwnerStatus.REVOKED) {
    throw new AppError("NOT_FOUND", "مالك الدورة غير متاح.", 404);
  }
  const course = await prisma.course.findUnique({ where: { id: input.courseId } });
  if (!course) throw new AppError("NOT_FOUND", "الكورس غير موجود.", 404);

  const other = await prisma.courseOwnerAssignment.findFirst({
    where: { courseId: course.id, unassignedAt: null, profileId: { not: profile.id } },
  });
  if (other) {
    throw new AppError("COURSE_ALREADY_ASSIGNED", "هذا الكورس مرتبط بمالك آخر.", 409);
  }

  const token = randomBytes(32).toString("hex");
  await prisma.$transaction(async (tx) => {
    const current = await tx.courseOwnerAssignment.findFirst({
      where: { profileId: profile.id, courseId: course.id, unassignedAt: null },
    });
    if (!current) {
      await tx.courseOwnerAssignment.create({
        data: {
          profileId: profile.id,
          courseId: course.id,
          assignedById: input.actorId,
          reason: input.reason,
        },
      });
    }
    const link = await tx.courseOwnerReferralLink.findUnique({
      where: { profileId_courseId: { profileId: profile.id, courseId: course.id } },
    });
    if (link) {
      await tx.courseOwnerReferralLink.update({
        where: { id: link.id },
        data: { token, active: profile.status === CourseOwnerStatus.ACTIVE },
      });
    } else {
      await tx.courseOwnerReferralLink.create({
        data: {
          profileId: profile.id,
          courseId: course.id,
          token,
          active: profile.status === CourseOwnerStatus.ACTIVE,
          createdById: input.actorId,
        },
      });
    }
  });

  await writeAuditLog({
    actorId: input.actorId,
    action: "COURSE_OWNER_COURSE_ASSIGNED",
    entityType: "CourseOwnerAssignment",
    entityId: profile.id,
    metadata: { courseId: course.id, reason: input.reason },
  });
  return { token };
}

export async function unassignCourse(input: {
  actorId: string;
  actorRole: string | undefined;
  userId: string;
  courseId: string;
  reason: string;
}): Promise<void> {
  assertCourseOwnerManager(input.actorRole);
  const profile = await prisma.courseOwnerProfile.findUnique({
    where: { userId: input.userId },
  });
  if (!profile) throw new AppError("NOT_FOUND", "مالك الدورة غير موجود.", 404);
  const assignment = await prisma.courseOwnerAssignment.findFirst({
    where: { profileId: profile.id, courseId: input.courseId, unassignedAt: null },
  });
  if (!assignment) throw new AppError("NOT_FOUND", "التعيين غير موجود.", 404);
  await prisma.courseOwnerAssignment.update({
    where: { id: assignment.id },
    data: { unassignedAt: new Date(), unassignedById: input.actorId, reason: input.reason },
  });
  await prisma.courseOwnerReferralLink.updateMany({
    where: { profileId: profile.id, courseId: input.courseId },
    data: { active: false },
  });
  await writeAuditLog({
    actorId: input.actorId,
    action: "COURSE_OWNER_COURSE_UNASSIGNED",
    entityType: "CourseOwnerAssignment",
    entityId: assignment.id,
    metadata: { courseId: input.courseId, reason: input.reason },
  });
}

export async function saveAgreement(input: {
  actorId: string;
  actorRole: string | undefined;
  userId: string;
  courseId: string | null;
  companySourcedOwnerRate: string;
  ownerSourcedOwnerRate: string;
  reason: string;
}): Promise<{ agreementId: string }> {
  assertCourseOwnerManager(input.actorRole);
  const companyRate = money(input.companySourcedOwnerRate);
  const ownerRate = money(input.ownerSourcedOwnerRate);
  try {
    assertOwnerRate(companyRate);
    assertOwnerRate(ownerRate);
  } catch {
    throw new AppError("INVALID_RATE", "النسبة يجب أن تكون بين 0% و 100%.", 400);
  }
  const profile = await prisma.courseOwnerProfile.findUnique({
    where: { userId: input.userId },
  });
  if (!profile) throw new AppError("NOT_FOUND", "مالك الدورة غير موجود.", 404);
  if (input.courseId) {
    const assigned = await prisma.courseOwnerAssignment.findFirst({
      where: { profileId: profile.id, courseId: input.courseId, unassignedAt: null },
    });
    if (!assigned) {
      throw new AppError("NOT_ASSIGNED", "لا يمكن ضبط نسبة لكورس غير معيّن.", 400);
    }
  }

  const now = new Date();
  const agreement = await prisma.$transaction(async (tx) => {
    await tx.courseOwnerAgreement.updateMany({
      where: {
        profileId: profile.id,
        courseId: input.courseId,
        supersededAt: null,
      },
      data: { supersededAt: now },
    });
    return tx.courseOwnerAgreement.create({
      data: {
        profileId: profile.id,
        courseId: input.courseId,
        companySourcedOwnerRate: companyRate,
        ownerSourcedOwnerRate: ownerRate,
        effectiveFrom: now,
        createdById: input.actorId,
        reason: input.reason,
      },
    });
  });

  await writeAuditLog({
    actorId: input.actorId,
    action: "COURSE_OWNER_AGREEMENT_VERSIONED",
    entityType: "CourseOwnerAgreement",
    entityId: agreement.id,
    metadata: {
      userId: input.userId,
      courseId: input.courseId,
      companySourcedOwnerRate: companyRate.toFixed(6),
      ownerSourcedOwnerRate: ownerRate.toFixed(6),
      reason: input.reason,
    },
  });
  return { agreementId: agreement.id };
}

export async function captureOwnerReferral(
  req: Request,
  res: Response,
  input: { token: string; courseSlug: string },
): Promise<{ captured: boolean }> {
  const settings = await getCourseOwnerPortalSettings();
  if (!settings.enabled) {
    throw new AppError("FEATURE_DISABLED", "روابط المالكين متوقفة.", 404);
  }
  const course = await prisma.course.findUnique({ where: { slug: input.courseSlug } });
  if (!course) throw new AppError("NOT_FOUND", "الكورس غير موجود.", 404);
  const link = await prisma.courseOwnerReferralLink.findUnique({
    where: { token: input.token },
    include: { profile: true },
  });
  if (
    !link ||
    !link.active ||
    link.courseId !== course.id ||
    link.profile.status !== CourseOwnerStatus.ACTIVE
  ) {
    throw new AppError("INVALID_OWNER_REF", "رابط المالك غير صالح.", 400);
  }
  const assignment = await prisma.courseOwnerAssignment.findFirst({
    where: { profileId: link.profileId, courseId: course.id, unassignedAt: null },
  });
  if (!assignment) throw new AppError("INVALID_OWNER_REF", "رابط المالك غير صالح.", 400);

  const key = ensureVisitorKey(req, res, settings.attributionWindowDays);
  const userId = req.auth?.userId ?? null;
  const expiresAt = new Date(Date.now() + settings.attributionWindowDays * 24 * 60 * 60 * 1000);
  await prisma.courseOwnerAttribution.create({
    data: {
      linkId: link.id,
      profileId: link.profileId,
      courseId: course.id,
      visitorKey: key,
      userId,
      expiresAt,
    },
  });
  return { captured: true };
}

export async function resolveCourseOwnerAttribution(input: {
  courseId: string;
  userId: string;
  visitorKey?: string | null;
  at?: Date;
}): Promise<string | null> {
  const settings = await getCourseOwnerPortalSettings();
  if (!settings.enabled) return null;
  const at = input.at ?? new Date();
  const ors: Prisma.CourseOwnerAttributionWhereInput[] = [{ userId: input.userId }];
  if (input.visitorKey) ors.push({ visitorKey: input.visitorKey });
  const row = await prisma.courseOwnerAttribution.findFirst({
    where: {
      courseId: input.courseId,
      expiresAt: { gte: at },
      OR: ors,
      profile: { status: CourseOwnerStatus.ACTIVE },
      link: { active: true },
    },
    orderBy: { capturedAt: "desc" },
  });
  if (!row) return null;
  const assignment = await prisma.courseOwnerAssignment.findFirst({
    where: {
      profileId: row.profileId,
      courseId: input.courseId,
      unassignedAt: null,
      assignedAt: { lte: at },
    },
  });
  return assignment ? row.id : null;
}

async function activeAssignment(courseId: string, at: Date) {
  return prisma.courseOwnerAssignment.findFirst({
    where: {
      courseId,
      assignedAt: { lte: at },
      OR: [{ unassignedAt: null }, { unassignedAt: { gt: at } }],
      profile: { status: { not: CourseOwnerStatus.REVOKED } },
    },
    include: { profile: true },
    orderBy: { assignedAt: "desc" },
  });
}

export async function allocateConfirmedSale(input: {
  courseId: string;
  paymentChannel: "CLIQ" | "APPLE_IAP";
  paymentRequestId?: string;
  appleIapPurchaseId?: string;
  revenueAmount: Prisma.Decimal;
  currency: string;
  earningsBasis: "GROSS_COLLECTED" | "ESTIMATED_LIST_PRICE";
  proceedsVerified: boolean;
  attributionId?: string | null;
  occurredAt: Date;
  attributionValidAt: Date;
}): Promise<{ created: boolean; reason?: string }> {
  const settings = await getCourseOwnerPortalSettings();
  if (!settings.enabled) return { created: false, reason: "DISABLED" };

  const idempotencyKey = input.paymentRequestId
    ? `sale:cliq:${input.paymentRequestId}`
    : `sale:apple:${input.appleIapPurchaseId}`;
  const existing = await prisma.courseOwnerAllocation.findUnique({
    where: { idempotencyKey },
  });
  if (existing) return { created: false, reason: "DUPLICATE" };

  const assignment = await activeAssignment(input.courseId, input.occurredAt);
  if (!assignment || assignment.profile.status === CourseOwnerStatus.SUSPENDED) {
    return { created: false, reason: "NO_ACTIVE_OWNER" };
  }

  const agreements = await prisma.courseOwnerAgreement.findMany({
    where: { profileId: assignment.profileId },
  });
  const agreement = selectAgreement(
    agreements as AgreementLike[],
    input.courseId,
    input.occurredAt,
  );
  if (!agreement) return { created: false, reason: "NO_AGREEMENT" };

  let validAttribution = false;
  if (input.attributionId) {
    const attribution = await prisma.courseOwnerAttribution.findUnique({
      where: { id: input.attributionId },
    });
    validAttribution = Boolean(
      attribution &&
        attribution.profileId === assignment.profileId &&
        attribution.courseId === input.courseId &&
        attribution.expiresAt >= input.attributionValidAt &&
        attribution.capturedAt <= input.attributionValidAt,
    );
  }
  const channel = channelForNewSale(validAttribution);
  const ownerRate = rateForChannel(agreement, channel);
  const split = splitRevenue(input.revenueAmount, ownerRate);

  try {
    await prisma.courseOwnerAllocation.create({
      data: {
        profileId: assignment.profileId,
        courseId: input.courseId,
        kind: "SALE",
        idempotencyKey,
        paymentRequestId: input.paymentRequestId ?? null,
        appleIapPurchaseId: input.appleIapPurchaseId ?? null,
        sourceChannel: channel,
        paymentChannel: input.paymentChannel,
        revenueAmount: input.revenueAmount,
        currency: input.currency || "JOD",
        companySourcedOwnerRate: agreement.companySourcedOwnerRate,
        ownerSourcedOwnerRate: agreement.ownerSourcedOwnerRate,
        ownerRate,
        companyRate: split.companyRate,
        ownerAmount: split.ownerAmount,
        companyAmount: split.companyAmount,
        earningsBasis: input.earningsBasis,
        proceedsVerified: input.proceedsVerified,
        agreementId: agreement.id,
        attributionId: validAttribution ? input.attributionId : null,
        ledgerStatus: CourseOwnerLedgerStatus.OUTSTANDING,
        attributionReason: validAttribution ? "owner_referral_link" : "no_valid_owner_referral",
        occurredAt: input.occurredAt,
      },
    });
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      return { created: false, reason: "DUPLICATE" };
    }
    throw error;
  }
  return { created: true };
}

export async function recordOwnerRefund(input: {
  actorId?: string | null;
  actorRole?: string;
  paymentRequestId?: string;
  appleIapPurchaseId?: string;
  amount: Prisma.Decimal;
  reason: string;
  evidence?: string;
  idempotencyKey: string;
  requireAdmin?: boolean;
}): Promise<{ created: boolean; reason?: string }> {
  if (input.requireAdmin !== false) {
    assertCourseOwnerManager(input.actorRole);
  }
  if (input.amount.lte(0)) {
    throw new AppError("INVALID_AMOUNT", "مبلغ الاسترداد يجب أن يكون أكبر من صفر.", 400);
  }
  const existing = await prisma.courseOwnerAllocation.findUnique({
    where: { idempotencyKey: input.idempotencyKey },
  });
  if (existing) return { created: false, reason: "DUPLICATE" };

  const sale = await prisma.courseOwnerAllocation.findFirst({
    where: {
      kind: "SALE",
      paymentRequestId: input.paymentRequestId,
      appleIapPurchaseId: input.appleIapPurchaseId,
    },
  });
  if (!sale || sale.ownerRate == null || sale.ledgerStatus === CourseOwnerLedgerStatus.HISTORICAL_UNVERIFIED) {
    return { created: false, reason: "NO_PAYABLE_SALE" };
  }
  const refunds = await prisma.courseOwnerAllocation.findMany({
    where: { refundOfAllocationId: sale.id, kind: "REFUND" },
  });
  const refunded = refunds.reduce((sum, row) => sum.add(row.revenueAmount.abs()), new Prisma.Decimal(0));
  const remaining = sale.revenueAmount.sub(refunded);
  let refundAmount = input.amount;
  if (refundAmount.gt(remaining)) {
    if (input.requireAdmin === false) {
      if (remaining.lte(0)) return { created: false, reason: "NOTHING_LEFT" };
      refundAmount = remaining;
    } else {
      throw new AppError("REFUND_EXCEEDS_SALE", "مبلغ الاسترداد أكبر من المتبقي.", 400);
    }
  }
  const split = splitRevenue(refundAmount, sale.ownerRate);
  await prisma.courseOwnerAllocation.create({
    data: {
      profileId: sale.profileId,
      courseId: sale.courseId,
      kind: "REFUND",
      idempotencyKey: input.idempotencyKey,
      paymentRequestId: sale.paymentRequestId,
      appleIapPurchaseId: sale.appleIapPurchaseId,
      refundOfAllocationId: sale.id,
      sourceChannel: sale.sourceChannel,
      paymentChannel: sale.paymentChannel,
      revenueAmount: refundAmount.neg(),
      currency: sale.currency,
      companySourcedOwnerRate: sale.companySourcedOwnerRate,
      ownerSourcedOwnerRate: sale.ownerSourcedOwnerRate,
      ownerRate: sale.ownerRate,
      companyRate: sale.companyRate,
      ownerAmount: split.ownerAmount.neg(),
      companyAmount: split.companyAmount.neg(),
      earningsBasis: sale.earningsBasis,
      proceedsVerified: sale.proceedsVerified,
      agreementId: sale.agreementId,
      ledgerStatus: CourseOwnerLedgerStatus.OUTSTANDING,
      attributionReason: "refund",
      note: input.reason,
      occurredAt: new Date(),
    },
  });
  await writeAuditLog({
    actorId: input.actorId,
    action: "COURSE_OWNER_REFUND_RECORDED",
    entityType: "CourseOwnerAllocation",
    entityId: sale.id,
    metadata: {
        amount: refundAmount.toFixed(3),
      evidence: input.evidence ?? null,
      reason: input.reason,
      idempotencyKey: input.idempotencyKey,
    },
  });
  return { created: true };
}

export async function reverseAllocationsForEnrollment(input: {
  studentId: string;
  courseId: string;
  enrollmentId: string;
  actorId?: string | null;
}): Promise<void> {
  const payments = await prisma.paymentRequest.findMany({
    where: {
      studentId: input.studentId,
      courseId: input.courseId,
      status: PaymentRequestStatus.APPROVED,
    },
  });
  for (const payment of payments) {
    await recordOwnerRefund({
      actorId: input.actorId,
      amount: payment.amount,
      reason: "إلغاء التسجيل",
      paymentRequestId: payment.id,
      idempotencyKey: `refund:revoke:${input.enrollmentId}:${payment.id}`,
      requireAdmin: false,
    }).catch(() => undefined);
  }
  const purchases = await prisma.appleIapPurchase.findMany({
    where: { studentId: input.studentId, courseId: input.courseId },
  });
  for (const purchase of purchases) {
    const sale = await prisma.courseOwnerAllocation.findFirst({
      where: { kind: "SALE", appleIapPurchaseId: purchase.id },
    });
    if (!sale) continue;
    await recordOwnerRefund({
      actorId: input.actorId,
      amount: sale.revenueAmount,
      reason: "إلغاء شراء Apple",
      appleIapPurchaseId: purchase.id,
      idempotencyKey: `refund:apple:${purchase.id}`,
      requireAdmin: false,
    }).catch(() => undefined);
  }
}

async function requireOwnerProfile(userId: string) {
  const settings = await assertPortalEnabled();
  const profile = await prisma.courseOwnerProfile.findUnique({
    where: { userId },
  });
  if (!profile || profile.status !== CourseOwnerStatus.ACTIVE) {
    throw new AppError("FORBIDDEN", "لا تملك صلاحية بوابة مالك الدورة.", 403);
  }
  return { profile, settings };
}

export async function getOwnerDashboard(input: {
  userId: string;
  courseId?: string;
  from?: Date;
  to?: Date;
}): Promise<Record<string, unknown>> {
  const { profile } = await requireOwnerProfile(input.userId);
  const assignments = await prisma.courseOwnerAssignment.findMany({
    where: { profileId: profile.id, unassignedAt: null },
    include: { course: { select: { id: true, title: true, slug: true, currency: true } } },
  });
  const assignedIds = assignments.map((row) => row.courseId);
  if (input.courseId && !assignedIds.includes(input.courseId)) {
    throw new AppError("FORBIDDEN", "هذا الكورس غير معيّن لحسابك.", 403);
  }
  const courseIds = input.courseId ? [input.courseId] : assignedIds;
  const occurred: Prisma.DateTimeFilter = {};
  if (input.from) occurred.gte = input.from;
  if (input.to) occurred.lte = input.to;
  const dateWhere = input.from || input.to ? occurred : undefined;

  const [agreements, links, payments, purchases, allocations, settlements] = await Promise.all([
    prisma.courseOwnerAgreement.findMany({ where: { profileId: profile.id } }),
    prisma.courseOwnerReferralLink.findMany({
      where: { profileId: profile.id, courseId: { in: courseIds }, active: true },
    }),
    prisma.paymentRequest.findMany({
      where: {
        courseId: { in: courseIds },
        status: PaymentRequestStatus.APPROVED,
        ...(dateWhere ? { reviewedAt: dateWhere } : {}),
      },
      select: {
        id: true,
        courseId: true,
        amount: true,
        currency: true,
        status: true,
        reviewedAt: true,
        createdAt: true,
        studentId: true,
      },
    }),
    prisma.appleIapPurchase.findMany({
      where: {
        courseId: { in: courseIds },
        status: { in: [AppleIapPurchaseStatus.ACTIVE, AppleIapPurchaseStatus.REVOKED] },
        ...(dateWhere ? { purchaseDate: dateWhere } : {}),
      },
      select: {
        id: true,
        courseId: true,
        purchaseDate: true,
        status: true,
        studentId: true,
      },
    }),
    prisma.courseOwnerAllocation.findMany({
      where: {
        profileId: profile.id,
        courseId: { in: courseIds },
        ...(dateWhere ? { occurredAt: dateWhere } : {}),
      },
    }),
    prisma.courseOwnerSettlement.findMany({
      where: { profileId: profile.id },
      orderBy: { createdAt: "desc" },
      take: 20,
    }),
  ]);

  const enrollmentPairs = [
    ...payments.map((row) => ({ studentId: row.studentId, courseId: row.courseId })),
    ...purchases.map((row) => ({ studentId: row.studentId, courseId: row.courseId })),
  ];
  const enrollments = enrollmentPairs.length
    ? await prisma.enrollment.findMany({
        where: {
          OR: enrollmentPairs.map((pair) => ({
            studentId: pair.studentId,
            courseId: pair.courseId,
          })),
        },
        select: { studentId: true, courseId: true, status: true },
      })
    : [];
  const revoked = new Set(
    enrollments
      .filter((row) => row.status === EnrollmentStatus.REVOKED)
      .map((row) => `${row.studentId}:${row.courseId}`),
  );

  const salesByPayment = new Map(
    allocations.filter((row) => row.kind === "SALE" && row.paymentRequestId).map((row) => [row.paymentRequestId!, row]),
  );
  const salesByApple = new Map(
    allocations.filter((row) => row.kind === "SALE" && row.appleIapPurchaseId).map((row) => [row.appleIapPurchaseId!, row]),
  );

  type Tx = {
    reference: string;
    occurredAt: string;
    courseId: string;
    paymentChannel: string;
    sourceChannel: string;
    attributionReason: string;
    paymentStatus: string;
    revenueAmount: string | null;
    ownerRate: string | null;
    ownerAmount: string | null;
    refundAmount: string | null;
    earningsBasis: string | null;
    proceedsVerified: boolean;
    historical: boolean;
  };

  const transactions: Tx[] = [];
  const courseTitle = new Map(assignments.map((row) => [row.courseId, row.course.title]));

  for (const payment of payments) {
    const sale = salesByPayment.get(payment.id);
    const refunds = allocations.filter((row) => row.kind === "REFUND" && row.paymentRequestId === payment.id);
    const refundSum = refunds.reduce((sum, row) => sum.add(row.revenueAmount), new Prisma.Decimal(0));
    const reversed = revoked.has(`${payment.studentId}:${payment.courseId}`);
    transactions.push({
      reference: `CLIQ-${payment.id.slice(-8)}`,
      occurredAt: (payment.reviewedAt ?? payment.createdAt).toISOString(),
      courseId: payment.courseId,
      paymentChannel: "CLIQ",
      sourceChannel: sale?.sourceChannel ?? "UNKNOWN",
      attributionReason: sale?.attributionReason ?? "historical_unverified",
      paymentStatus: reversed ? "REVERSED" : "APPROVED",
      revenueAmount: sale ? dec(sale.revenueAmount) : payment.amount.toFixed(3),
      ownerRate: rateText(sale?.ownerRate),
      ownerAmount: dec(sale?.ownerAmount),
      refundAmount: refundSum.eq(0) ? null : dec(refundSum),
      earningsBasis: sale?.earningsBasis ?? null,
      proceedsVerified: sale?.proceedsVerified ?? false,
      historical: !sale || sale.ledgerStatus === CourseOwnerLedgerStatus.HISTORICAL_UNVERIFIED,
    });
  }

  for (const purchase of purchases) {
    const sale = salesByApple.get(purchase.id);
    const refunds = allocations.filter((row) => row.kind === "REFUND" && row.appleIapPurchaseId === purchase.id);
    const refundSum = refunds.reduce((sum, row) => sum.add(row.revenueAmount), new Prisma.Decimal(0));
    transactions.push({
      reference: `APPLE-${purchase.id.slice(-8)}`,
      occurredAt: purchase.purchaseDate.toISOString(),
      courseId: purchase.courseId,
      paymentChannel: "APPLE_IAP",
      sourceChannel: sale?.sourceChannel ?? "UNKNOWN",
      attributionReason: sale?.attributionReason ?? "historical_unverified",
      paymentStatus: purchase.status,
      revenueAmount: dec(sale?.revenueAmount),
      ownerRate: rateText(sale?.ownerRate),
      ownerAmount: dec(sale?.ownerAmount),
      refundAmount: refundSum.eq(0) ? null : dec(refundSum),
      earningsBasis: sale?.earningsBasis ?? "ESTIMATED_LIST_PRICE",
      proceedsVerified: sale?.proceedsVerified ?? false,
      historical: !sale || sale.ledgerStatus === CourseOwnerLedgerStatus.HISTORICAL_UNVERIFIED,
    });
  }

  const confirmed = transactions.filter((row) => row.paymentStatus !== "REVERSED" && row.paymentStatus !== "REVOKED");
  let outstanding = new Prisma.Decimal(0);
  let held = new Prisma.Decimal(0);
  let settled = new Prisma.Decimal(0);
  for (const row of allocations) {
    if (
      row.ledgerStatus === CourseOwnerLedgerStatus.VOID ||
      row.ledgerStatus === CourseOwnerLedgerStatus.HISTORICAL_UNVERIFIED ||
      row.ownerAmount == null
    ) {
      continue;
    }
    const open = row.ownerAmount.sub(row.settledAmount);
    settled = settled.add(row.settledAmount);
    if (row.proceedsVerified) outstanding = outstanding.add(open);
    else held = held.add(open);
  }

  const courses = courseIds.map((courseId) => {
    const rows = transactions.filter((row) => row.courseId === courseId);
    const live = rows.filter((row) => row.paymentStatus !== "REVERSED");
    const agreement = selectAgreement(agreements as AgreementLike[], courseId, new Date());
    const courseAlloc = allocations.filter((row) => row.courseId === courseId && row.ownerAmount);
    const earned = courseAlloc
      .filter((row) => row.ledgerStatus !== CourseOwnerLedgerStatus.HISTORICAL_UNVERIFIED && row.ledgerStatus !== CourseOwnerLedgerStatus.VOID)
      .reduce((sum, row) => sum.add(row.ownerAmount ?? 0), new Prisma.Decimal(0));
    return {
      courseId,
      title: courseTitle.get(courseId) ?? "",
      confirmedSales: live.length,
      companySourcedSales: live.filter((row) => row.sourceChannel === "COMPANY_SOURCED").length,
      ownerSourcedSales: live.filter((row) => row.sourceChannel === "OWNER_SOURCED").length,
      unattributedSales: live.filter((row) => row.sourceChannel === "UNKNOWN").length,
      companySourcedOwnerRate: agreement ? agreement.companySourcedOwnerRate.toFixed(4) : null,
      ownerSourcedOwnerRate: agreement ? agreement.ownerSourcedOwnerRate.toFixed(4) : null,
      companyShareCompanySourced: agreement ? new Prisma.Decimal(1).sub(agreement.companySourcedOwnerRate).toFixed(4) : null,
      companyShareOwnerSourced: agreement ? new Prisma.Decimal(1).sub(agreement.ownerSourcedOwnerRate).toFixed(4) : null,
      ownerEarnings: earned.toFixed(3),
      settlementStatus: earned.eq(0) ? "NONE" : "SEE_BALANCES",
    };
  });

  const origin = process.env.CLIENT_ORIGIN ?? "https://studyzhouse.com";
  return {
    summary: {
      courses: assignments.length,
      confirmedSales: confirmed.length,
      companySourcedSales: confirmed.filter((row) => row.sourceChannel === "COMPANY_SOURCED").length,
      ownerSourcedSales: confirmed.filter((row) => row.sourceChannel === "OWNER_SOURCED").length,
      unattributedSales: confirmed.filter((row) => row.sourceChannel === "UNKNOWN").length,
      totalEarned: outstanding.add(held).add(settled).toFixed(3),
      heldEarnings: held.toFixed(3),
      settledEarnings: settled.toFixed(3),
      outstandingEarnings: outstanding.toFixed(3),
      currency: "JOD",
    },
    courses,
    links: links.map((link) => {
      const course = assignments.find((row) => row.courseId === link.courseId)?.course;
      return {
        courseId: link.courseId,
        courseTitle: course?.title ?? "",
        url: course ? `${origin}/courses/${course.slug}?owner_ref=${link.token}` : "",
      };
    }),
    transactions: transactions
      .map((row) => ({ ...row, courseTitle: courseTitle.get(row.courseId) ?? "" }))
      .sort((a, b) => (a.occurredAt < b.occurredAt ? 1 : -1)),
    settlements: settlements.map((row) => ({
      id: row.id,
      amount: row.amount.toFixed(3),
      currency: row.currency,
      note: row.note,
      createdAt: row.createdAt.toISOString(),
    })),
  };
}

export async function listCourseOwners(actorRole: string | undefined, query: string | undefined) {
  assertCourseOwnerManager(actorRole);
  assertSearch(query);
  const profiles = await prisma.courseOwnerProfile.findMany({
    where: query
      ? {
          user: {
            OR: [
              { email: { contains: query, mode: "insensitive" } },
              { fullName: { contains: query, mode: "insensitive" } },
            ],
          },
        }
      : undefined,
    include: {
      user: { select: { id: true, fullName: true, email: true, role: true, status: true } },
      assignments: { where: { unassignedAt: null }, select: { courseId: true, course: { select: { title: true } } } },
    },
    orderBy: { promotedAt: "desc" },
    take: 50,
  });
  return profiles.map((profile) => ({
    profileId: profile.id,
    status: profile.status,
    user: profile.user,
    courses: profile.assignments.map((row) => ({ id: row.courseId, title: row.course.title })),
  }));
}

function assertSearch(query: string | undefined): void {
  if (query && query.length > 200) {
    throw new AppError("INVALID_QUERY", "عبارة البحث طويلة.", 400);
  }
}

export async function getCourseOwnerAdminDetail(actorRole: string | undefined, userId: string) {
  assertCourseOwnerManager(actorRole);
  const profile = await prisma.courseOwnerProfile.findUnique({
    where: { userId },
    include: {
      user: { select: { id: true, fullName: true, email: true, role: true, status: true } },
      assignments: {
        orderBy: { assignedAt: "desc" },
        include: { course: { select: { id: true, title: true, slug: true, status: true } } },
      },
      agreements: { orderBy: { effectiveFrom: "desc" } },
      allocations: { orderBy: { occurredAt: "desc" }, take: 100 },
      settlements: { orderBy: { createdAt: "desc" }, take: 30 },
    },
  });
  if (!profile) throw new AppError("NOT_FOUND", "مالك الدورة غير موجود.", 404);
  const [corrections, links] = await Promise.all([
    prisma.courseOwnerAttributionCorrection.findMany({
      where: { allocation: { profileId: profile.id } },
      orderBy: { createdAt: "desc" },
      take: 50,
    }),
    prisma.courseOwnerReferralLink.findMany({
      where: { profileId: profile.id, active: true },
      select: { courseId: true, token: true },
    }),
  ]);
  const linkByCourse = new Map(links.map((link) => [link.courseId, link.token]));
  const origin = process.env.CLIENT_ORIGIN ?? "https://studyzhouse.com";
  return {
    profile: {
      id: profile.id,
      status: profile.status,
      statusReason: profile.statusReason,
      promotedAt: profile.promotedAt.toISOString(),
      user: profile.user,
    },
    assignments: profile.assignments.map((row) => ({
      courseId: row.courseId,
      title: row.course.title,
      slug: row.course.slug,
      courseStatus: row.course.status,
      active: row.unassignedAt == null,
      assignedAt: row.assignedAt.toISOString(),
      unassignedAt: row.unassignedAt?.toISOString() ?? null,
      referralUrl: linkByCourse.has(row.courseId)
        ? `${origin}/courses/${row.course.slug}?owner_ref=${linkByCourse.get(row.courseId)}`
        : null,
    })),
    agreements: profile.agreements.map((row) => ({
      id: row.id,
      courseId: row.courseId,
      companySourcedOwnerRate: row.companySourcedOwnerRate.toFixed(6),
      ownerSourcedOwnerRate: row.ownerSourcedOwnerRate.toFixed(6),
      effectiveFrom: row.effectiveFrom.toISOString(),
      supersededAt: row.supersededAt?.toISOString() ?? null,
      reason: row.reason,
      createdById: row.createdById,
    })),
    allocations: profile.allocations.map((row) => ({
      id: row.id,
      courseId: row.courseId,
      kind: row.kind,
      sourceChannel: row.sourceChannel,
      paymentChannel: row.paymentChannel,
      revenueAmount: dec(row.revenueAmount),
      ownerRate: rateText(row.ownerRate),
      ownerAmount: dec(row.ownerAmount),
      companyAmount: dec(row.companyAmount),
      settledAmount: dec(row.settledAmount),
      ledgerStatus: row.ledgerStatus,
      earningsBasis: row.earningsBasis,
      proceedsVerified: row.proceedsVerified,
      paymentRequestId: row.paymentRequestId,
      appleIapPurchaseId: row.appleIapPurchaseId,
      occurredAt: row.occurredAt.toISOString(),
      attributionReason: row.attributionReason,
    })),
    settlements: profile.settlements.map((row) => ({
      id: row.id,
      amount: row.amount.toFixed(3),
      note: row.note,
      evidence: row.evidence,
      createdAt: row.createdAt.toISOString(),
      recordedById: row.recordedById,
    })),
    corrections: corrections.map((row) => ({
      id: row.id,
      allocationId: row.allocationId,
      previousChannel: row.previousChannel,
      nextChannel: row.nextChannel,
      previousOwnerAmount: dec(row.previousOwnerAmount),
      nextOwnerAmount: dec(row.nextOwnerAmount),
      evidence: row.evidence,
      reason: row.reason,
      actorId: row.actorId,
      createdAt: row.createdAt.toISOString(),
    })),
  };
}

export async function searchStudentsForPromotion(actorRole: string | undefined, query: string) {
  assertCourseOwnerManager(actorRole);
  const q = query.trim();
  if (q.length < 2) return [];
  const users = await prisma.user.findMany({
    where: {
      role: UserRole.STUDENT,
      status: { not: UserStatus.DELETED },
      OR: [
        { email: { contains: q, mode: "insensitive" } },
        { fullName: { contains: q, mode: "insensitive" } },
      ],
    },
    select: { id: true, fullName: true, email: true, role: true },
    take: 20,
  });
  return users;
}

export async function listAssignableCourses(actorRole: string | undefined) {
  assertCourseOwnerManager(actorRole);
  return prisma.course.findMany({
    select: { id: true, title: true, slug: true, status: true },
    orderBy: { title: "asc" },
    take: 300,
  });
}

export async function reconcileHistoricalSale(input: {
  actorId: string;
  actorRole: string | undefined;
  userId: string;
  paymentRequestId?: string;
  appleIapPurchaseId?: string;
  channel: "COMPANY_SOURCED" | "OWNER_SOURCED" | "UNKNOWN";
  applyPayable: boolean;
  companySourcedOwnerRate?: string;
  ownerSourcedOwnerRate?: string;
  evidence: string;
  reason: string;
}): Promise<{ allocationId: string }> {
  assertCourseOwnerManager(input.actorRole);
  if (input.applyPayable && input.channel === "UNKNOWN") {
    throw new AppError("INVALID_CHANNEL", "لا تُحتسب مستحقات لمصدر غير معروف.", 400);
  }
  const profile = await prisma.courseOwnerProfile.findUnique({ where: { userId: input.userId } });
  if (!profile) throw new AppError("NOT_FOUND", "مالك الدورة غير موجود.", 404);

  const payment = input.paymentRequestId
    ? await prisma.paymentRequest.findUnique({ where: { id: input.paymentRequestId } })
    : null;
  const purchase = input.appleIapPurchaseId
    ? await prisma.appleIapPurchase.findUnique({
        where: { id: input.appleIapPurchaseId },
        include: { course: { select: { price: true, currency: true } } },
      })
    : null;
  if (input.paymentRequestId && (!payment || payment.status !== PaymentRequestStatus.APPROVED)) {
    throw new AppError("NOT_FOUND", "لا توجد عملية Cliq مؤكدة.", 404);
  }
  if (input.appleIapPurchaseId && (!purchase || purchase.status !== AppleIapPurchaseStatus.ACTIVE)) {
    throw new AppError("NOT_FOUND", "لا توجد عملية Apple مؤكدة.", 404);
  }
  const courseId = payment?.courseId ?? purchase?.courseId;
  if (!courseId) throw new AppError("NOT_FOUND", "العملية غير موجودة.", 404);
  const assigned = await prisma.courseOwnerAssignment.findFirst({
    where: { profileId: profile.id, courseId, unassignedAt: null },
  });
  if (!assigned) throw new AppError("NOT_ASSIGNED", "الكورس غير معيّن لهذا المالك.", 400);

  const idempotencyKey = payment ? `sale:cliq:${payment.id}` : `sale:apple:${purchase!.id}`;
  const duplicate = await prisma.courseOwnerAllocation.findUnique({ where: { idempotencyKey } });
  if (duplicate) throw new AppError("ALREADY_RECORDED", "هذه العملية مسجلة مسبقًا.", 409);

  let ownerAmount: Prisma.Decimal | null = null;
  let companyAmount: Prisma.Decimal | null = null;
  let ownerRate: Prisma.Decimal | null = null;
  let companyRate: Prisma.Decimal | null = null;
  let companySnap: Prisma.Decimal | null = null;
  let ownerSnap: Prisma.Decimal | null = null;
  const revenue = payment
    ? payment.amount
    : purchase?.course.price ?? null;
  if (input.applyPayable) {
    if (!revenue) throw new AppError("NO_AMOUNT", "لا يوجد مبلغ موثوق لهذه العملية.", 400);
    companySnap = money(input.companySourcedOwnerRate!);
    ownerSnap = money(input.ownerSourcedOwnerRate!);
    assertOwnerRate(companySnap);
    assertOwnerRate(ownerSnap);
    ownerRate = input.channel === "OWNER_SOURCED" ? ownerSnap : companySnap;
    const split = splitRevenue(revenue, ownerRate);
    ownerAmount = split.ownerAmount;
    companyAmount = split.companyAmount;
    companyRate = split.companyRate;
  }

  const created = await prisma.courseOwnerAllocation.create({
    data: {
      profileId: profile.id,
      courseId,
      kind: "SALE",
      idempotencyKey,
      paymentRequestId: payment?.id ?? null,
      appleIapPurchaseId: purchase?.id ?? null,
      sourceChannel: input.channel as CourseOwnerSourceChannel,
      paymentChannel: payment ? "CLIQ" : "APPLE_IAP",
      revenueAmount: revenue ?? new Prisma.Decimal(0),
      currency: payment?.currency ?? purchase?.course.currency ?? "JOD",
      companySourcedOwnerRate: companySnap,
      ownerSourcedOwnerRate: ownerSnap,
      ownerRate,
      companyRate,
      ownerAmount,
      companyAmount,
      earningsBasis: payment ? "GROSS_COLLECTED" : "ESTIMATED_LIST_PRICE",
      proceedsVerified: Boolean(payment),
      ledgerStatus: input.applyPayable
        ? CourseOwnerLedgerStatus.OUTSTANDING
        : CourseOwnerLedgerStatus.HISTORICAL_UNVERIFIED,
      attributionReason: input.applyPayable ? "admin_reconciliation" : "historical_unverified",
      note: input.reason,
      occurredAt: payment?.reviewedAt ?? purchase?.purchaseDate ?? new Date(),
    },
  });
  await prisma.courseOwnerAttributionCorrection.create({
    data: {
      allocationId: created.id,
      previousChannel: CourseOwnerSourceChannel.UNKNOWN,
      nextChannel: input.channel as CourseOwnerSourceChannel,
      previousOwnerAmount: null,
      nextOwnerAmount: ownerAmount,
      evidence: input.evidence,
      reason: input.reason,
      actorId: input.actorId,
    },
  });
  await writeAuditLog({
    actorId: input.actorId,
    action: "COURSE_OWNER_HISTORICAL_RECONCILED",
    entityType: "CourseOwnerAllocation",
    entityId: created.id,
    metadata: {
      applyPayable: input.applyPayable,
      channel: input.channel,
      evidence: input.evidence,
      reason: input.reason,
    },
  });
  return { allocationId: created.id };
}

export async function correctAttribution(input: {
  actorId: string;
  actorRole: string | undefined;
  allocationId: string;
  channel: "COMPANY_SOURCED" | "OWNER_SOURCED";
  evidence: string;
  reason: string;
}): Promise<void> {
  assertCourseOwnerManager(input.actorRole);
  const sale = await prisma.courseOwnerAllocation.findUnique({
    where: { id: input.allocationId },
  });
  if (!sale || sale.kind !== "SALE") {
    throw new AppError("NOT_FOUND", "قيد البيع غير موجود.", 404);
  }
  if (sale.settledAmount.gt(0) || sale.ledgerStatus === CourseOwnerLedgerStatus.SETTLED) {
    throw new AppError("ALREADY_SETTLED", "لا يمكن تعديل عملية سُوّيت. سجّل تعديلًا عكسيًا.", 400);
  }
  if (
    sale.companySourcedOwnerRate == null ||
    sale.ownerSourcedOwnerRate == null ||
    sale.ledgerStatus === CourseOwnerLedgerStatus.HISTORICAL_UNVERIFIED
  ) {
    throw new AppError("NO_SNAPSHOT", "هذه العملية بلا نسب مثبّتة. استخدم التسوية التاريخية.", 400);
  }
  const ownerRate = rateForChannel(
    {
      companySourcedOwnerRate: sale.companySourcedOwnerRate,
      ownerSourcedOwnerRate: sale.ownerSourcedOwnerRate,
    },
    input.channel,
  );
  const split = splitRevenue(sale.revenueAmount, ownerRate);
  await prisma.$transaction(async (tx) => {
    await tx.courseOwnerAllocation.update({
      where: { id: sale.id },
      data: {
        sourceChannel: input.channel,
        ownerRate,
        companyRate: split.companyRate,
        ownerAmount: split.ownerAmount,
        companyAmount: split.companyAmount,
        attributionReason: "admin_correction",
      },
    });
    await tx.courseOwnerAttributionCorrection.create({
      data: {
        allocationId: sale.id,
        previousChannel: sale.sourceChannel,
        nextChannel: input.channel,
        previousOwnerAmount: sale.ownerAmount,
        nextOwnerAmount: split.ownerAmount,
        evidence: input.evidence,
        reason: input.reason,
        actorId: input.actorId,
      },
    });
  });
  await writeAuditLog({
    actorId: input.actorId,
    action: "COURSE_OWNER_ATTRIBUTION_CORRECTED",
    entityType: "CourseOwnerAllocation",
    entityId: sale.id,
    beforeJson: {
      sourceChannel: sale.sourceChannel,
      ownerAmount: sale.ownerAmount?.toFixed(3) ?? null,
    },
    afterJson: {
      sourceChannel: input.channel,
      ownerAmount: split.ownerAmount.toFixed(3),
      evidence: input.evidence,
      reason: input.reason,
    },
  });
}

export async function recordSettlement(input: {
  actorId: string;
  actorRole: string | undefined;
  userId: string;
  amount: string;
  note: string;
  evidence: string;
}): Promise<{ settlementId: string }> {
  assertCourseOwnerManager(input.actorRole);
  const profile = await prisma.courseOwnerProfile.findUnique({ where: { userId: input.userId } });
  if (!profile) throw new AppError("NOT_FOUND", "مالك الدورة غير موجود.", 404);
  const amount = money(input.amount);
  const open = await prisma.courseOwnerAllocation.findMany({
    where: {
      profileId: profile.id,
      ledgerStatus: CourseOwnerLedgerStatus.OUTSTANDING,
      ownerAmount: { not: null },
    },
    orderBy: { occurredAt: "asc" },
  });
  const positive = open.filter((row) => row.ownerAmount!.gt(row.settledAmount));
  let lines: Array<{ id: string; amount: Prisma.Decimal }> = [];
  try {
    lines = planSettlement(
      positive.map((row) => ({
        id: row.id,
        ownerAmount: row.ownerAmount!,
        settledAmount: row.settledAmount,
        createdAt: row.occurredAt,
      })),
      amount,
    );
  } catch {
    throw new AppError("SETTLEMENT_EXCEEDS_OUTSTANDING", "المبلغ أكبر من المستحق غير المسدد.", 400);
  }

  const settlement = await prisma.$transaction(async (tx) => {
    const created = await tx.courseOwnerSettlement.create({
      data: {
        profileId: profile.id,
        amount,
        currency: "JOD",
        note: input.note,
        evidence: input.evidence,
        recordedById: input.actorId,
        lines: {
          create: lines.map((line) => ({ allocationId: line.id, amount: line.amount })),
        },
      },
    });
    for (const line of lines) {
      const current = positive.find((row) => row.id === line.id)!;
      const nextSettled = current.settledAmount.add(line.amount);
      await tx.courseOwnerAllocation.update({
        where: { id: line.id },
        data: {
          settledAmount: nextSettled,
          ledgerStatus: nextSettled.gte(current.ownerAmount!)
            ? CourseOwnerLedgerStatus.SETTLED
            : CourseOwnerLedgerStatus.OUTSTANDING,
        },
      });
    }
    return created;
  });

  await writeAuditLog({
    actorId: input.actorId,
    action: "COURSE_OWNER_SETTLEMENT_RECORDED",
    entityType: "CourseOwnerSettlement",
    entityId: settlement.id,
    metadata: {
      userId: input.userId,
      amount: amount.toFixed(3),
      note: input.note,
      evidence: input.evidence,
      transfersFunds: false,
    },
  });
  return { settlementId: settlement.id };
}

export async function updatePortalSettings(input: {
  actorId: string;
  actorRole: string | undefined;
  enabled?: boolean;
  attributionWindowDays?: number;
  reason: string;
}): Promise<PortalSettings> {
  assertCourseOwnerManager(input.actorRole);
  const current = await getCourseOwnerPortalSettings();
  const next: PortalSettings = {
    enabled: input.enabled ?? current.enabled,
    attributionWindowDays: input.attributionWindowDays ?? current.attributionWindowDays,
  };
  await prisma.appSetting.upsert({
    where: { key: COURSE_OWNER_PORTAL_SETTING_KEY },
    create: { key: COURSE_OWNER_PORTAL_SETTING_KEY, valueJson: next },
    update: { valueJson: next },
  });
  await writeAuditLog({
    actorId: input.actorId,
    action: "COURSE_OWNER_SETTINGS_UPDATED",
    entityType: "AppSetting",
    entityId: COURSE_OWNER_PORTAL_SETTING_KEY,
    beforeJson: current,
    afterJson: { ...next, reason: input.reason },
  });
  return next;
}

export async function listUnattributedSales(actorRole: string | undefined, userId: string) {
  assertCourseOwnerManager(actorRole);
  const profile = await prisma.courseOwnerProfile.findUnique({ where: { userId } });
  if (!profile) throw new AppError("NOT_FOUND", "مالك الدورة غير موجود.", 404);
  const assignments = await prisma.courseOwnerAssignment.findMany({
    where: { profileId: profile.id, unassignedAt: null },
    select: { courseId: true },
  });
  const courseIds = assignments.map((row) => row.courseId);
  const [payments, purchases, allocations] = await Promise.all([
    prisma.paymentRequest.findMany({
      where: { courseId: { in: courseIds }, status: PaymentRequestStatus.APPROVED },
      select: { id: true, courseId: true, amount: true, currency: true, reviewedAt: true },
    }),
    prisma.appleIapPurchase.findMany({
      where: { courseId: { in: courseIds }, status: AppleIapPurchaseStatus.ACTIVE },
      select: { id: true, courseId: true, purchaseDate: true },
    }),
    prisma.courseOwnerAllocation.findMany({
      where: { profileId: profile.id, kind: "SALE" },
      select: { paymentRequestId: true, appleIapPurchaseId: true, ledgerStatus: true, sourceChannel: true },
    }),
  ]);
  const knownPayments = new Set(allocations.map((row) => row.paymentRequestId).filter(Boolean));
  const knownApple = new Set(allocations.map((row) => row.appleIapPurchaseId).filter(Boolean));
  return {
    cliq: payments
      .filter((row) => !knownPayments.has(row.id))
      .map((row) => ({
        id: row.id,
        courseId: row.courseId,
        amount: row.amount.toFixed(2),
        currency: row.currency,
        reviewedAt: row.reviewedAt?.toISOString() ?? null,
        sourceChannel: "UNKNOWN",
      })),
    apple: purchases
      .filter((row) => !knownApple.has(row.id))
      .map((row) => ({
        id: row.id,
        courseId: row.courseId,
        purchaseDate: row.purchaseDate.toISOString(),
        sourceChannel: "UNKNOWN",
        earningsBasis: "ESTIMATED_LIST_PRICE",
      })),
  };
}

export { VISITOR_COOKIE };
