import {
  EnrollmentSource,
  EnrollmentStatus,
  PricingType,
  Prisma,
  ReferralAttributionSource,
  ReferralCommissionStatus,
  ReferralWithdrawalStatus,
} from "@prisma/client";
import { randomBytes } from "node:crypto";

import { AppError } from "../lib/AppError.js";
import { coursePricingSelect, getAmountDue } from "../lib/coursePricing.js";
import { prisma } from "../lib/prisma.js";
import {
  computeCommissionAmount,
  isPositiveMoney,
  money,
  moneyAdd,
  moneyCmp,
  moneyMin,
  moneySub,
  moneyZero,
} from "../lib/referralMoney.js";
import {
  getReferralProgramSettings,
  isReferralProgramEnabled,
  resolveCourseCommissionRate,
} from "./referralProgram.service.js";

function opaqueCode(bytes = 18): string {
  // URL-safe, non-guessable, not derived from user ids.
  return randomBytes(bytes).toString("base64url");
}

async function assertPaidEntitlement(studentId: string, courseId: string) {
  const enrollment = await prisma.enrollment.findUnique({
    where: { studentId_courseId: { studentId, courseId } },
    select: { id: true, status: true, source: true },
  });
  if (!enrollment || enrollment.status === EnrollmentStatus.REVOKED) {
    throw new AppError(
      "REFERRAL_NOT_ELIGIBLE",
      "يجب أن تمتلك الكورس بشراء مدفوع صالح قبل مشاركة رابط الإحالة.",
      403,
    );
  }
  const paidSources: EnrollmentSource[] = [
    EnrollmentSource.CLIQ_PAYMENT,
    EnrollmentSource.PAYMENT,
  ];
  // Manual admin / activation / free / Apple IAP are not Phase-1 referrer entitlements.
  if (!paidSources.includes(enrollment.source)) {
    throw new AppError(
      "REFERRAL_NOT_ELIGIBLE",
      "الإحالة متاحة فقط لمن اشترى الكورس عبر الدفع المؤكد على الويب.",
      403,
    );
  }
  return enrollment;
}

export async function ensureStudentReferralProfile(studentId: string) {
  const existing = await prisma.studentReferralProfile.findUnique({
    where: { studentId },
  });
  if (existing) return existing;
  for (let i = 0; i < 5; i += 1) {
    const code = opaqueCode(16);
    try {
      return await prisma.studentReferralProfile.create({
        data: { studentId, code },
      });
    } catch (err) {
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === "P2002"
      ) {
        continue;
      }
      throw err;
    }
  }
  throw new AppError("INTERNAL", "تعذّر إنشاء رمز الإحالة.", 500);
}

export async function getOrCreateCourseReferralLink(
  studentId: string,
  courseId: string,
) {
  if (!(await isReferralProgramEnabled())) {
    throw new AppError(
      "REFERRAL_DISABLED",
      "برنامج الإحالات غير مفعّل حالياً.",
      503,
    );
  }

  const course = await prisma.course.findUnique({
    where: { id: courseId },
    select: {
      id: true,
      title: true,
      slug: true,
      ...coursePricingSelect,
      currency: true,
      status: true,
    },
  });
  const amountDue = course ? getAmountDue(course) : null;
  if (!course || amountDue === null) {
    throw new AppError(
      "REFERRAL_NOT_ELIGIBLE",
      "لا يمكن إنشاء رابط إحالة لكورس مجاني أو بدون سعر.",
      400,
    );
  }

  await assertPaidEntitlement(studentId, courseId);
  await ensureStudentReferralProfile(studentId);

  const rateInfo = await resolveCourseCommissionRate(courseId);
  if (!rateInfo.eligible) {
    throw new AppError(
      "REFERRAL_NOT_ELIGIBLE",
      "هذا الكورس غير مشمول حالياً في برنامج الإحالات.",
      400,
    );
  }

  let link = await prisma.courseReferralLink.findUnique({
    where: { referrerId_courseId: { referrerId: studentId, courseId } },
  });
  if (!link) {
    for (let i = 0; i < 5; i += 1) {
      const code = opaqueCode(18);
      try {
        link = await prisma.courseReferralLink.create({
          data: { referrerId: studentId, courseId, code },
        });
        break;
      } catch (err) {
        if (
          err instanceof Prisma.PrismaClientKnownRequestError &&
          err.code === "P2002"
        ) {
          continue;
        }
        throw err;
      }
    }
  }
  if (!link) {
    throw new AppError("INTERNAL", "تعذّر إنشاء رابط الإحالة.", 500);
  }

  const expected = computeCommissionAmount(amountDue, rateInfo.rate);
  return {
    linkId: link.id,
    code: link.code,
    path: `/r/${encodeURIComponent(link.code)}`,
    course: {
      id: course.id,
      title: course.title,
      slug: course.slug,
      price: amountDue.toString(),
      currency: course.currency,
    },
    commissionRate: rateInfo.rate.toFixed(),
    expectedCommission: expected.toFixed(),
  };
}

export async function resolveReferralCode(code: string) {
  const link = await prisma.courseReferralLink.findUnique({
    where: { code },
    include: {
      course: {
        select: {
          id: true,
          title: true,
          slug: true,
          status: true,
          ...coursePricingSelect,
          currency: true,
        },
      },
      referrer: { select: { id: true, fullName: true } },
    },
  });
  if (!link || !link.isActive) {
    throw new AppError("NOT_FOUND", "رابط الإحالة غير صالح.", 404);
  }
  return link;
}

/**
 * Public/safe attribution capture. Idempotent within the window for the same visitor/user.
 */
export async function trackReferralAttribution(input: {
  code: string;
  visitorKey?: string | null;
  referredUserId?: string | null;
  source?: ReferralAttributionSource;
  preferCheckoutCode?: boolean;
}) {
  if (!(await isReferralProgramEnabled())) {
    return { tracked: false as const, reason: "disabled" as const };
  }

  const link = await resolveReferralCode(input.code);
  const settings = await getReferralProgramSettings();
  const rateInfo = await resolveCourseCommissionRate(link.courseId);
  if (!rateInfo.eligible || link.course.pricingType !== PricingType.PAID) {
    return { tracked: false as const, reason: "ineligible_course" as const };
  }

  if (input.referredUserId && input.referredUserId === link.referrerId) {
    throw new AppError(
      "REFERRAL_SELF",
      "لا يمكنك استخدام رابط الإحالة الخاص بك.",
      400,
    );
  }

  const now = new Date();
  const expiresAt = new Date(
    now.getTime() + settings.attributionWindowDays * 24 * 60 * 60 * 1000,
  );

  // Checkout-entered code takes precedence: create a fresh attribution.
  if (input.preferCheckoutCode && input.referredUserId) {
    const created = await prisma.referralAttribution.create({
      data: {
        courseId: link.courseId,
        referrerId: link.referrerId,
        linkId: link.id,
        codeUsed: link.code,
        referredUserId: input.referredUserId,
        visitorKey: input.visitorKey ?? null,
        source: ReferralAttributionSource.CHECKOUT_CODE,
        expiresAt,
      },
    });
    return {
      tracked: true as const,
      attributionId: created.id,
      courseSlug: link.course.slug,
      expiresAt: created.expiresAt.toISOString(),
    };
  }

  // First valid attribution wins for this visitor/user+course within window.
  const existing = await prisma.referralAttribution.findFirst({
    where: {
      courseId: link.courseId,
      expiresAt: { gt: now },
      consumedAt: null,
      OR: [
        input.referredUserId
          ? { referredUserId: input.referredUserId }
          : undefined,
        input.visitorKey ? { visitorKey: input.visitorKey } : undefined,
      ].filter(Boolean) as Prisma.ReferralAttributionWhereInput[],
    },
    orderBy: { createdAt: "asc" },
  });
  if (existing) {
    if (input.referredUserId && !existing.referredUserId) {
      await prisma.referralAttribution.update({
        where: { id: existing.id },
        data: { referredUserId: input.referredUserId },
      });
    }
    return {
      tracked: true as const,
      attributionId: existing.id,
      courseSlug: link.course.slug,
      expiresAt: existing.expiresAt.toISOString(),
      reused: true,
    };
  }

  const created = await prisma.referralAttribution.create({
    data: {
      courseId: link.courseId,
      referrerId: link.referrerId,
      linkId: link.id,
      codeUsed: link.code,
      referredUserId: input.referredUserId ?? null,
      visitorKey: input.visitorKey ?? null,
      source: input.source ?? ReferralAttributionSource.LINK,
      expiresAt,
    },
  });

  return {
    tracked: true as const,
    attributionId: created.id,
    courseSlug: link.course.slug,
    expiresAt: created.expiresAt.toISOString(),
  };
}

export async function bindVisitorAttributionsToUser(
  visitorKey: string,
  userId: string,
) {
  if (!(await isReferralProgramEnabled())) return { updated: 0 };
  const now = new Date();
  const result = await prisma.referralAttribution.updateMany({
    where: {
      visitorKey,
      referredUserId: null,
      expiresAt: { gt: now },
      consumedAt: null,
      NOT: { referrerId: userId },
    },
    data: { referredUserId: userId },
  });
  return { updated: result.count };
}

async function findActiveAttributionForBuyer(input: {
  buyerId: string;
  courseId: string;
  explicitCode?: string | null;
}) {
  const now = new Date();
  if (input.explicitCode) {
    const link = await prisma.courseReferralLink.findUnique({
      where: { code: input.explicitCode },
    });
    if (
      link &&
      link.isActive &&
      link.courseId === input.courseId &&
      link.referrerId !== input.buyerId
    ) {
      const tracked = await trackReferralAttribution({
        code: link.code,
        referredUserId: input.buyerId,
        preferCheckoutCode: true,
        source: ReferralAttributionSource.CHECKOUT_CODE,
      });
      if (tracked.tracked) {
        return prisma.referralAttribution.findUnique({
          where: { id: tracked.attributionId },
        });
      }
    }
  }

  return prisma.referralAttribution.findFirst({
    where: {
      courseId: input.courseId,
      referredUserId: input.buyerId,
      expiresAt: { gt: now },
      consumedAt: null,
      NOT: { referrerId: input.buyerId },
    },
    orderBy: { createdAt: "asc" },
  });
}

/**
 * Called after Cliq payment approval inside/after the enrollment transaction.
 * Idempotent on paymentRequestId.
 */
export async function createCommissionForApprovedPayment(input: {
  paymentRequestId: string;
  buyerId: string;
  courseId: string;
  enrollmentId: string;
  baseAmount: Prisma.Decimal;
  currency: string;
  referralCode?: string | null;
  actorId?: string | null;
}) {
  if (!(await isReferralProgramEnabled())) {
    return { created: false as const, reason: "disabled" as const };
  }

  const existing = await prisma.referralCommission.findUnique({
    where: { paymentRequestId: input.paymentRequestId },
  });
  if (existing) {
    return { created: false as const, reason: "already_exists" as const, commissionId: existing.id };
  }

  const course = await prisma.course.findUnique({
    where: { id: input.courseId },
    select: { pricingType: true },
  });
  if (!course || course.pricingType !== PricingType.PAID) {
    return { created: false as const, reason: "free_or_invalid" as const };
  }
  if (!isPositiveMoney(input.baseAmount)) {
    return { created: false as const, reason: "non_positive_base" as const };
  }

  const attribution = await findActiveAttributionForBuyer({
    buyerId: input.buyerId,
    courseId: input.courseId,
    explicitCode: input.referralCode,
  });
  if (!attribution) {
    return { created: false as const, reason: "no_attribution" as const };
  }
  if (attribution.referrerId === input.buyerId) {
    return { created: false as const, reason: "self_referral" as const };
  }

  const rateInfo = await resolveCourseCommissionRate(input.courseId);
  if (!rateInfo.eligible || !isPositiveMoney(rateInfo.rate)) {
    return { created: false as const, reason: "course_ineligible" as const };
  }

  // Referrer must still hold a paid entitlement at earn time.
  const referrerEnrollment = await prisma.enrollment.findUnique({
    where: {
      studentId_courseId: {
        studentId: attribution.referrerId,
        courseId: input.courseId,
      },
    },
    select: { status: true, source: true },
  });
  const paidSources: EnrollmentSource[] = [
    EnrollmentSource.CLIQ_PAYMENT,
    EnrollmentSource.PAYMENT,
  ];
  if (
    !referrerEnrollment ||
    referrerEnrollment.status === EnrollmentStatus.REVOKED ||
    !paidSources.includes(referrerEnrollment.source)
  ) {
    return { created: false as const, reason: "referrer_not_entitled" as const };
  }

  const settings = await getReferralProgramSettings();
  const commissionAmount = computeCommissionAmount(input.baseAmount, rateInfo.rate);
  const availableAt = new Date(
    Date.now() + settings.holdingPeriodDays * 24 * 60 * 60 * 1000,
  );

  try {
    const commission = await prisma.$transaction(async (tx) => {
      const dup = await tx.referralCommission.findUnique({
        where: { paymentRequestId: input.paymentRequestId },
      });
      if (dup) return dup;

      const created = await tx.referralCommission.create({
        data: {
          referrerId: attribution.referrerId,
          buyerId: input.buyerId,
          courseId: input.courseId,
          paymentRequestId: input.paymentRequestId,
          attributionId: attribution.id,
          enrollmentId: input.enrollmentId,
          baseAmount: input.baseAmount,
          currency: input.currency,
          rateApplied: rateInfo.rate,
          commissionAmount,
          remainingAmount: commissionAmount,
          status: ReferralCommissionStatus.PENDING,
          availableAt,
        },
      });

      await tx.referralCommissionEvent.create({
        data: {
          commissionId: created.id,
          fromStatus: null,
          toStatus: ReferralCommissionStatus.PENDING,
          amountDelta: commissionAmount,
          reason: "PAYMENT_APPROVED",
          actorId: input.actorId ?? null,
        },
      });

      await tx.referralAttribution.update({
        where: { id: attribution.id },
        data: { consumedAt: new Date() },
      });

      return created;
    });

    return {
      created: true as const,
      commissionId: commission.id,
      amount: commission.commissionAmount.toString(),
    };
  } catch (err) {
    if (
      err instanceof Prisma.PrismaClientKnownRequestError &&
      err.code === "P2002"
    ) {
      const again = await prisma.referralCommission.findUnique({
        where: { paymentRequestId: input.paymentRequestId },
      });
      return {
        created: false as const,
        reason: "already_exists" as const,
        commissionId: again?.id,
      };
    }
    throw err;
  }
}

export async function promoteDueCommissionsToAvailable(now = new Date()) {
  const due = await prisma.referralCommission.findMany({
    where: {
      status: ReferralCommissionStatus.PENDING,
      availableAt: { lte: now },
    },
    select: { id: true },
    take: 200,
  });
  for (const row of due) {
    await prisma.$transaction(async (tx) => {
      const current = await tx.referralCommission.findUnique({
        where: { id: row.id },
      });
      if (!current || current.status !== ReferralCommissionStatus.PENDING) return;
      await tx.referralCommission.update({
        where: { id: row.id },
        data: { status: ReferralCommissionStatus.AVAILABLE },
      });
      await tx.referralCommissionEvent.create({
        data: {
          commissionId: row.id,
          fromStatus: ReferralCommissionStatus.PENDING,
          toStatus: ReferralCommissionStatus.AVAILABLE,
          reason: "HOLDING_PERIOD_ELAPSED",
        },
      });
    });
  }
  return { promoted: due.length };
}

export async function reverseCommissionForEnrollment(input: {
  enrollmentId: string;
  reason: string;
  actorId?: string | null;
}) {
  const commission = await prisma.referralCommission.findFirst({
    where: { enrollmentId: input.enrollmentId },
  });
  if (!commission) return { reversed: false as const };
  return reverseCommission({
    commissionId: commission.id,
    reason: input.reason,
    actorId: input.actorId,
  });
}

export async function reverseCommission(input: {
  commissionId: string;
  reason: string;
  amount?: string;
  actorId?: string | null;
}) {
  return prisma.$transaction(async (tx) => {
    const row = await tx.referralCommission.findUnique({
      where: { id: input.commissionId },
    });
    if (!row) {
      throw new AppError("NOT_FOUND", "العمولة غير موجودة.", 404);
    }
    if (row.status === ReferralCommissionStatus.REVERSED) {
      return { reversed: false as const, already: true as const, commissionId: row.id };
    }

    const reverseAmount = input.amount
      ? moneyMin(input.amount, row.remainingAmount)
      : money(row.remainingAmount);

    if (!isPositiveMoney(reverseAmount)) {
      throw new AppError("VALIDATION_ERROR", "مبلغ الاسترجاع غير صالح.", 400);
    }

    const remaining = moneySub(row.remainingAmount, reverseAmount);
    const fullyReversed = moneyCmp(remaining, 0) <= 0;
    // After an external payout, freeze for auditable recovery even if remaining hits 0.
    const wasPaidOut =
      row.status === ReferralCommissionStatus.PAID || row.paidAt != null;
    const nextStatus = wasPaidOut
      ? ReferralCommissionStatus.FROZEN
      : fullyReversed
        ? ReferralCommissionStatus.REVERSED
        : row.status;

    const updated = await tx.referralCommission.update({
      where: { id: row.id },
      data: {
        remainingAmount: remaining,
        status: nextStatus,
        reversedAt: fullyReversed ? new Date() : row.reversedAt,
        reverseReason: input.reason,
      },
    });

    await tx.referralCommissionEvent.create({
      data: {
        commissionId: row.id,
        fromStatus: row.status,
        toStatus: nextStatus,
        amountDelta: reverseAmount.negated(),
        reason: input.reason,
        actorId: input.actorId ?? null,
      },
    });

    return {
      reversed: true as const,
      commissionId: updated.id,
      remainingAmount: updated.remainingAmount.toString(),
      status: updated.status,
    };
  });
}

export async function getStudentReferralBalances(studentId: string) {
  await promoteDueCommissionsToAvailable();
  const rows = await prisma.referralCommission.findMany({
    where: { referrerId: studentId },
    select: {
      status: true,
      remainingAmount: true,
      commissionAmount: true,
    },
  });

  let pending = moneyZero();
  let available = moneyZero();
  let paid = moneyZero();
  let reversed = moneyZero();
  let frozen = moneyZero();
  let successfulSales = 0;

  for (const row of rows) {
    if (
      row.status === ReferralCommissionStatus.PENDING ||
      row.status === ReferralCommissionStatus.AVAILABLE ||
      row.status === ReferralCommissionStatus.PAID
    ) {
      if (isPositiveMoney(row.remainingAmount) || row.status === ReferralCommissionStatus.PAID) {
        successfulSales += 1;
      }
    }
    if (row.status === ReferralCommissionStatus.PENDING) {
      pending = moneyAdd(pending, row.remainingAmount);
    } else if (row.status === ReferralCommissionStatus.AVAILABLE) {
      available = moneyAdd(available, row.remainingAmount);
    } else if (row.status === ReferralCommissionStatus.PAID) {
      paid = moneyAdd(paid, row.commissionAmount);
    } else if (row.status === ReferralCommissionStatus.REVERSED) {
      reversed = moneyAdd(reversed, row.commissionAmount);
    } else if (row.status === ReferralCommissionStatus.FROZEN) {
      // Clawback / post-payout recovery state — not withdrawable.
      frozen = moneyAdd(
        frozen,
        isPositiveMoney(row.remainingAmount)
          ? row.remainingAmount
          : row.commissionAmount,
      );
    }
  }

  return {
    currency: "JOD",
    totalEarned: moneyAdd(moneyAdd(pending, available), paid).toFixed(),
    pending: pending.toFixed(),
    available: available.toFixed(),
    paid: paid.toFixed(),
    reversed: reversed.toFixed(),
    frozen: frozen.toFixed(),
    successfulSales,
  };
}

export async function listStudentEligibleShareCourses(studentId: string) {
  if (!(await isReferralProgramEnabled())) return [];
  const enrollments = await prisma.enrollment.findMany({
    where: {
      studentId,
      status: { in: [EnrollmentStatus.ACTIVE, EnrollmentStatus.COMPLETED] },
      source: {
        in: [EnrollmentSource.CLIQ_PAYMENT, EnrollmentSource.PAYMENT],
      },
      course: { pricingType: PricingType.PAID, price: { not: null } },
    },
    include: {
      course: {
        select: {
          id: true,
          title: true,
          slug: true,
          ...coursePricingSelect,
          currency: true,
        },
      },
    },
    orderBy: { createdAt: "desc" },
  });

  const out = [];
  for (const en of enrollments) {
    const rateInfo = await resolveCourseCommissionRate(en.courseId);
    if (!rateInfo.eligible) continue;
    // Commission follows what the buyer pays, so quote it on the discounted price.
    const amountDue = getAmountDue(en.course);
    if (amountDue === null) continue;
    const expected = computeCommissionAmount(amountDue, rateInfo.rate);
    out.push({
      courseId: en.course.id,
      title: en.course.title,
      slug: en.course.slug,
      price: amountDue.toString(),
      currency: en.course.currency,
      commissionRate: rateInfo.rate.toFixed(),
      expectedCommission: expected.toFixed(),
    });
  }
  return out;
}

export async function listStudentCommissions(studentId: string) {
  await promoteDueCommissionsToAvailable();
  const rows = await prisma.referralCommission.findMany({
    where: { referrerId: studentId },
    include: {
      course: { select: { id: true, title: true, slug: true } },
    },
    orderBy: { createdAt: "desc" },
    take: 100,
  });
  return rows.map((row) => ({
    id: row.id,
    course: row.course,
    status: row.status,
    baseAmount: row.baseAmount.toString(),
    rateApplied: row.rateApplied.toString(),
    commissionAmount: row.commissionAmount.toString(),
    remainingAmount: row.remainingAmount.toString(),
    currency: row.currency,
    availableAt: row.availableAt.toISOString(),
    createdAt: row.createdAt.toISOString(),
    paidAt: row.paidAt?.toISOString() ?? null,
    reversedAt: row.reversedAt?.toISOString() ?? null,
  }));
}

export async function submitWithdrawalRequest(input: {
  studentId: string;
  amount: string;
  payoutMethod?: string;
  payoutDetails?: string;
  studentNote?: string;
}) {
  if (!(await isReferralProgramEnabled())) {
    throw new AppError("REFERRAL_DISABLED", "برنامج الإحالات غير مفعّل.", 503);
  }
  await promoteDueCommissionsToAvailable();
  const settings = await getReferralProgramSettings();
  const amount = money(input.amount);
  if (moneyCmp(amount, settings.minWithdrawalAmount) < 0) {
    throw new AppError(
      "WITHDRAWAL_TOO_SMALL",
      `الحد الأدنى للسحب هو ${settings.minWithdrawalAmount}.`,
      400,
    );
  }

  const pendingOpen = await prisma.referralWithdrawalRequest.findFirst({
    where: {
      studentId: input.studentId,
      status: {
        in: [
          ReferralWithdrawalStatus.PENDING,
          ReferralWithdrawalStatus.APPROVED,
        ],
      },
    },
  });
  if (pendingOpen) {
    throw new AppError(
      "WITHDRAWAL_PENDING",
      "لديك طلب سحب قيد المعالجة بالفعل.",
      409,
    );
  }

  const balances = await getStudentReferralBalances(input.studentId);
  if (moneyCmp(amount, balances.available) > 0) {
    throw new AppError(
      "INSUFFICIENT_AVAILABLE",
      "المبلغ المطلوب أكبر من الأرباح المتاحة للسحب.",
      400,
    );
  }

  // Reserve AVAILABLE commissions FIFO up to amount (status stays AVAILABLE until admin pays).
  return prisma.$transaction(async (tx) => {
    // Only AVAILABLE with positive remaining — never FROZEN/REVERSED/PAID/PENDING.
    const available = await tx.referralCommission.findMany({
      where: {
        referrerId: input.studentId,
        status: ReferralCommissionStatus.AVAILABLE,
        remainingAmount: { gt: 0 },
        paidAt: null,
        reversedAt: null,
      },
      orderBy: { availableAt: "asc" },
    });

    let remaining = amount;
    const reservedIds: string[] = [];
    for (const row of available) {
      if (!isPositiveMoney(remaining)) break;
      if (!isPositiveMoney(row.remainingAmount)) continue;
      reservedIds.push(row.id);
      remaining = moneySub(remaining, row.remainingAmount);
    }
    if (isPositiveMoney(remaining)) {
      throw new AppError(
        "INSUFFICIENT_AVAILABLE",
        "تعذّر حجز عمولات كافية للسحب.",
        400,
      );
    }

    const withdrawal = await tx.referralWithdrawalRequest.create({
      data: {
        studentId: input.studentId,
        amount,
        currency: "JOD",
        payoutMethod: input.payoutMethod ?? null,
        payoutDetails: input.payoutDetails ?? null,
        studentNote: input.studentNote ?? null,
      },
    });

    await tx.referralCommission.updateMany({
      where: { id: { in: reservedIds } },
      data: { withdrawalRequestId: withdrawal.id },
    });

    return {
      id: withdrawal.id,
      amount: withdrawal.amount.toString(),
      status: withdrawal.status,
      createdAt: withdrawal.createdAt.toISOString(),
    };
  });
}
