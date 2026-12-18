import {
  ReferralCommissionStatus,
  ReferralWithdrawalStatus,
} from "@prisma/client";

import { AppError } from "../lib/AppError.js";
import { prisma } from "../lib/prisma.js";
import { money, moneyAdd, moneyZero } from "../lib/referralMoney.js";
import { writeAuditLog } from "./audit.service.js";
import {
  promoteDueCommissionsToAvailable,
  reverseCommission,
} from "./referral.service.js";
import {
  getReferralProgramSettings,
  upsertReferralProgramSettings,
  type ReferralProgramSettings,
} from "./referralProgram.service.js";

export async function getAdminReferralDashboard() {
  await promoteDueCommissionsToAvailable();
  const [settings, commissions, withdrawals, attributions] = await Promise.all([
    getReferralProgramSettings(),
    prisma.referralCommission.findMany({
      select: {
        status: true,
        baseAmount: true,
        commissionAmount: true,
        remainingAmount: true,
        suspiciousFlag: true,
      },
    }),
    prisma.referralWithdrawalRequest.groupBy({
      by: ["status"],
      _count: { _all: true },
      _sum: { amount: true },
    }),
    prisma.referralAttribution.count(),
  ]);

  let attributableRevenue = moneyZero();
  let commissionsGenerated = moneyZero();
  let pending = moneyZero();
  let available = moneyZero();
  let paid = moneyZero();
  let reversed = moneyZero();
  let suspicious = 0;

  for (const row of commissions) {
    attributableRevenue = moneyAdd(attributableRevenue, row.baseAmount);
    commissionsGenerated = moneyAdd(commissionsGenerated, row.commissionAmount);
    if (row.suspiciousFlag) suspicious += 1;
    if (row.status === ReferralCommissionStatus.PENDING) {
      pending = moneyAdd(pending, row.remainingAmount);
    } else if (row.status === ReferralCommissionStatus.AVAILABLE) {
      available = moneyAdd(available, row.remainingAmount);
    } else if (row.status === ReferralCommissionStatus.PAID) {
      paid = moneyAdd(paid, row.commissionAmount);
    } else if (row.status === ReferralCommissionStatus.REVERSED) {
      reversed = moneyAdd(reversed, row.commissionAmount);
    }
  }

  return {
    program: settings,
    totals: {
      attributableRevenue: attributableRevenue.toFixed(),
      commissionsGenerated: commissionsGenerated.toFixed(),
      pending: pending.toFixed(),
      available: available.toFixed(),
      paid: paid.toFixed(),
      reversed: reversed.toFixed(),
      attributions,
      commissionsCount: commissions.length,
      suspiciousCount: suspicious,
    },
    withdrawals: withdrawals.map((w) => ({
      status: w.status,
      count: w._count._all,
      amount: w._sum.amount?.toString() ?? "0",
    })),
  };
}

export async function listAdminCommissions(query: {
  status?: string;
  courseId?: string;
  referrerId?: string;
  limit?: number;
}) {
  await promoteDueCommissionsToAvailable();
  const rows = await prisma.referralCommission.findMany({
    where: {
      status: query.status
        ? (query.status as ReferralCommissionStatus)
        : undefined,
      courseId: query.courseId,
      referrerId: query.referrerId,
    },
    include: {
      course: { select: { id: true, title: true, slug: true } },
      referrer: { select: { id: true, fullName: true, email: true } },
      buyer: { select: { id: true, fullName: true } },
    },
    orderBy: { createdAt: "desc" },
    take: Math.min(query.limit ?? 50, 200),
  });

  return rows.map((row) => ({
    id: row.id,
    status: row.status,
    course: row.course,
    referrer: {
      id: row.referrer.id,
      fullName: row.referrer.fullName,
      email: row.referrer.email,
    },
    buyer: { id: row.buyer.id, fullName: row.buyer.fullName },
    baseAmount: row.baseAmount.toString(),
    rateApplied: row.rateApplied.toString(),
    commissionAmount: row.commissionAmount.toString(),
    remainingAmount: row.remainingAmount.toString(),
    currency: row.currency,
    suspiciousFlag: row.suspiciousFlag,
    availableAt: row.availableAt.toISOString(),
    createdAt: row.createdAt.toISOString(),
    paymentRequestId: row.paymentRequestId,
  }));
}

export async function listAdminWithdrawals(status?: string) {
  const rows = await prisma.referralWithdrawalRequest.findMany({
    where: status ? { status: status as ReferralWithdrawalStatus } : undefined,
    include: {
      student: { select: { id: true, fullName: true, email: true } },
      commissions: { select: { id: true, remainingAmount: true, status: true } },
    },
    orderBy: { createdAt: "desc" },
    take: 100,
  });
  return rows.map((row) => ({
    id: row.id,
    status: row.status,
    amount: row.amount.toString(),
    currency: row.currency,
    payoutMethod: row.payoutMethod,
    payoutDetails: row.payoutDetails,
    studentNote: row.studentNote,
    adminNote: row.adminNote,
    rejectionReason: row.rejectionReason,
    payoutReference: row.payoutReference,
    student: row.student,
    commissionIds: row.commissions.map((c) => c.id),
    createdAt: row.createdAt.toISOString(),
    reviewedAt: row.reviewedAt?.toISOString() ?? null,
    paidAt: row.paidAt?.toISOString() ?? null,
  }));
}

export async function reviewWithdrawalRequest(input: {
  withdrawalId: string;
  action: "APPROVE" | "REJECT" | "MARK_PAID";
  adminNote?: string;
  rejectionReason?: string;
  payoutReference?: string;
  actorId: string;
  req?: Parameters<typeof writeAuditLog>[0]["req"];
}) {
  const row = await prisma.referralWithdrawalRequest.findUnique({
    where: { id: input.withdrawalId },
    include: { commissions: true },
  });
  if (!row) throw new AppError("NOT_FOUND", "طلب السحب غير موجود.", 404);

  if (input.action === "APPROVE") {
    if (row.status !== ReferralWithdrawalStatus.PENDING) {
      throw new AppError("INVALID_STATUS", "لا يمكن اعتماد هذا الطلب.", 400);
    }
    const updated = await prisma.referralWithdrawalRequest.update({
      where: { id: row.id },
      data: {
        status: ReferralWithdrawalStatus.APPROVED,
        reviewedById: input.actorId,
        reviewedAt: new Date(),
        adminNote: input.adminNote ?? null,
      },
    });
    await writeAuditLog({
      actorId: input.actorId,
      action: "REFERRAL_WITHDRAWAL_APPROVED",
      entityType: "ReferralWithdrawalRequest",
      entityId: row.id,
      metadata: { amount: row.amount.toString() },
      req: input.req,
    });
    return updated;
  }

  if (input.action === "REJECT") {
    if (
      row.status !== ReferralWithdrawalStatus.PENDING &&
      row.status !== ReferralWithdrawalStatus.APPROVED
    ) {
      throw new AppError("INVALID_STATUS", "لا يمكن رفض هذا الطلب.", 400);
    }
    const updated = await prisma.$transaction(async (tx) => {
      await tx.referralCommission.updateMany({
        where: { withdrawalRequestId: row.id },
        data: { withdrawalRequestId: null },
      });
      return tx.referralWithdrawalRequest.update({
        where: { id: row.id },
        data: {
          status: ReferralWithdrawalStatus.REJECTED,
          reviewedById: input.actorId,
          reviewedAt: new Date(),
          adminNote: input.adminNote ?? null,
          rejectionReason: input.rejectionReason ?? "مرفوض من الإدارة",
        },
      });
    });
    await writeAuditLog({
      actorId: input.actorId,
      action: "REFERRAL_WITHDRAWAL_REJECTED",
      entityType: "ReferralWithdrawalRequest",
      entityId: row.id,
      metadata: { reason: input.rejectionReason },
      req: input.req,
    });
    return updated;
  }

  // MARK_PAID — external manual payout confirmed
  if (
    row.status !== ReferralWithdrawalStatus.APPROVED &&
    row.status !== ReferralWithdrawalStatus.PENDING
  ) {
    throw new AppError("INVALID_STATUS", "لا يمكن تسجيل دفع لهذا الطلب.", 400);
  }

  const updated = await prisma.$transaction(async (tx) => {
    const commissions = await tx.referralCommission.findMany({
      where: { withdrawalRequestId: row.id },
    });
    for (const c of commissions) {
      if (c.status === ReferralCommissionStatus.AVAILABLE || c.status === ReferralCommissionStatus.PENDING) {
        await tx.referralCommission.update({
          where: { id: c.id },
          data: {
            status: ReferralCommissionStatus.PAID,
            paidAt: new Date(),
          },
        });
        await tx.referralCommissionEvent.create({
          data: {
            commissionId: c.id,
            fromStatus: c.status,
            toStatus: ReferralCommissionStatus.PAID,
            reason: "WITHDRAWAL_MARKED_PAID",
            actorId: input.actorId,
          },
        });
      }
    }
    return tx.referralWithdrawalRequest.update({
      where: { id: row.id },
      data: {
        status: ReferralWithdrawalStatus.PAID,
        reviewedById: input.actorId,
        reviewedAt: new Date(),
        paidAt: new Date(),
        payoutReference: input.payoutReference ?? null,
        adminNote: input.adminNote ?? row.adminNote,
      },
    });
  });

  await writeAuditLog({
    actorId: input.actorId,
    action: "REFERRAL_WITHDRAWAL_MARKED_PAID",
    entityType: "ReferralWithdrawalRequest",
    entityId: row.id,
    metadata: {
      amount: row.amount.toString(),
      payoutReference: input.payoutReference,
    },
    req: input.req,
  });
  return updated;
}

export async function upsertCourseReferralConfig(input: {
  courseId: string;
  isEligible: boolean;
  commissionRate?: number | null;
  maxCommissionRate?: number | null;
  actorId: string;
}) {
  if (input.isEligible) {
    if (input.maxCommissionRate == null || !(input.maxCommissionRate > 0)) {
      throw new AppError(
        "MARGIN_REQUIRED",
        "يجب تحديد سقف الهامش (maxCommissionRate) قبل تفعيل أهلية الكورس للإحالة.",
        400,
      );
    }
    if (
      input.commissionRate != null &&
      input.commissionRate > input.maxCommissionRate
    ) {
      throw new AppError(
        "RATE_ABOVE_MARGIN",
        "نسبة العمولة تتجاوز سقف الهامش المعتمد للكورس.",
        400,
      );
    }
  }

  const row = await prisma.courseReferralConfig.upsert({
    where: { courseId: input.courseId },
    create: {
      courseId: input.courseId,
      isEligible: input.isEligible,
      commissionRate:
        input.commissionRate == null ? null : money(input.commissionRate),
      maxCommissionRate:
        input.maxCommissionRate == null ? null : money(input.maxCommissionRate),
      updatedById: input.actorId,
    },
    update: {
      isEligible: input.isEligible,
      commissionRate:
        input.commissionRate === undefined
          ? undefined
          : input.commissionRate == null
            ? null
            : money(input.commissionRate),
      maxCommissionRate:
        input.maxCommissionRate === undefined
          ? undefined
          : input.maxCommissionRate == null
            ? null
            : money(input.maxCommissionRate),
      updatedById: input.actorId,
    },
  });
  await writeAuditLog({
    actorId: input.actorId,
    action: "COURSE_REFERRAL_CONFIG_UPSERTED",
    entityType: "CourseReferralConfig",
    entityId: row.id,
    metadata: {
      courseId: input.courseId,
      isEligible: input.isEligible,
      commissionRate: input.commissionRate,
    },
  });
  return row;
}

export async function patchProgramSettings(
  patch: Partial<ReferralProgramSettings>,
  actorId: string,
) {
  return upsertReferralProgramSettings(patch, actorId);
}

export async function adminReverseCommission(input: {
  commissionId: string;
  reason: string;
  amount?: string;
  actorId: string;
}) {
  const result = await reverseCommission({
    commissionId: input.commissionId,
    reason: input.reason,
    amount: input.amount,
    actorId: input.actorId,
  });
  await writeAuditLog({
    actorId: input.actorId,
    action: "REFERRAL_COMMISSION_REVERSED",
    entityType: "ReferralCommission",
    entityId: input.commissionId,
    metadata: { reason: input.reason, amount: input.amount ?? null, result },
  });
  return result;
}

/**
 * Auditable recovery acknowledgment after a paid commission was frozen.
 * Does not mutate historic ledger amounts or reopen withdrawability.
 */
export async function recordPaidCommissionRecovery(input: {
  commissionId: string;
  recoveryNote: string;
  recoveryReference?: string;
  actorId: string;
}) {
  const row = await prisma.referralCommission.findUnique({
    where: { id: input.commissionId },
  });
  if (!row) throw new AppError("NOT_FOUND", "العمولة غير موجودة.", 404);
  if (row.status !== ReferralCommissionStatus.FROZEN) {
    throw new AppError(
      "INVALID_STATUS",
      "تسجيل الاسترداد متاح فقط للعمولات المجمّدة بعد دفع سابق.",
      400,
    );
  }

  await prisma.referralCommissionEvent.create({
    data: {
      commissionId: row.id,
      fromStatus: ReferralCommissionStatus.FROZEN,
      toStatus: ReferralCommissionStatus.FROZEN,
      reason: "RECOVERY_RECORDED",
      actorId: input.actorId,
      metadataJson: {
        recoveryNote: input.recoveryNote,
        recoveryReference: input.recoveryReference ?? null,
      },
    },
  });

  await writeAuditLog({
    actorId: input.actorId,
    action: "REFERRAL_COMMISSION_RECOVERY_RECORDED",
    entityType: "ReferralCommission",
    entityId: row.id,
    metadata: {
      recoveryNote: input.recoveryNote,
      recoveryReference: input.recoveryReference ?? null,
      remainingAmount: row.remainingAmount.toString(),
      commissionAmount: row.commissionAmount.toString(),
    },
  });

  return {
    id: row.id,
    status: row.status,
    remainingAmount: row.remainingAmount.toString(),
  };
}

export async function listPerCoursePerformance() {
  const rows = await prisma.referralCommission.groupBy({
    by: ["courseId"],
    _count: { _all: true },
    _sum: { baseAmount: true, commissionAmount: true },
  });
  const courseIds = rows.map((r) => r.courseId);
  const courses = await prisma.course.findMany({
    where: { id: { in: courseIds } },
    select: { id: true, title: true, slug: true },
  });
  const byId = new Map(courses.map((c) => [c.id, c]));
  return rows.map((r) => ({
    course: byId.get(r.courseId) ?? { id: r.courseId, title: "?", slug: "?" },
    sales: r._count._all,
    revenue: r._sum.baseAmount?.toString() ?? "0",
    commissions: r._sum.commissionAmount?.toString() ?? "0",
  }));
}
