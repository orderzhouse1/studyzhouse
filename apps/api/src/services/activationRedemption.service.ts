import { ActivationCodeStatus, CourseStatus, EnrollmentSource, EnrollmentStatus, type Prisma } from "@prisma/client";

import { AppError } from "../lib/AppError.js";

/**
 * Canonical activation-code redemption, shared by the student "redeem" endpoint and the OrderzHouse grant flow.
 * Must run inside a transaction: the guarded usedCount update is what makes single use race-safe.
 */
export async function redeemActivationCodeInTx(
  tx: Prisma.TransactionClient,
  input: { activationCodeId: string; studentId: string; courseId?: string; ipAddress?: string; userAgent?: string; viaIntegrationGrant?: boolean },
) {
  const { studentId } = input;
  const ac = await tx.activationCode.findUnique({
    where: { id: input.activationCodeId },
    include: { course: true, integrationGrant: { select: { id: true } } },
  });
  if (!ac) {
    throw new AppError(
      "INVALID_CODE",
      "كود التفعيل غير صالح أو منتهٍ.",
      400,
    );
  }

  // A code issued for an external link is bound to one confirmed student: only that flow may consume it.
  if (ac.integrationGrant && !input.viaIntegrationGrant) {
    throw new AppError(
      "INVALID_CODE",
      "كود التفعيل غير صالح أو منتهٍ.",
      400,
    );
  }

  if (ac.status !== ActivationCodeStatus.ACTIVE) {
    throw new AppError(
      "CODE_INACTIVE",
      "هذا الكود غير مفعّل.",
      400,
    );
  }

  if (ac.course.status !== CourseStatus.PUBLISHED) {
    throw new AppError(
      "COURSE_UNAVAILABLE",
      "الكورس غير متاح حاليًا.",
      400,
    );
  }

  if (input.courseId && ac.courseId !== input.courseId) {
    throw new AppError(
      "CODE_WRONG_COURSE",
      "هذا الكود لا يخص هذا الكورس.",
      400,
    );
  }

  if (ac.expiresAt && ac.expiresAt.getTime() < Date.now()) {
    throw new AppError("CODE_EXPIRED", "انتهت صلاحية هذا الكود.", 400);
  }

  if (ac.usedCount >= ac.maxUses) {
    throw new AppError(
      "CODE_DEPLETED",
      "استُنفدت عدد مرات استخدام هذا الكود.",
      400,
    );
  }

  const priorRedeem = await tx.codeRedemption.findFirst({
    where: {
      activationCodeId: ac.id,
      studentId,
    },
  });
  if (priorRedeem) {
    throw new AppError(
      "ALREADY_REDEEMED",
      "سبق أن استخدمت هذا الكود.",
      409,
    );
  }

  const existingEnroll = await tx.enrollment.findUnique({
    where: {
      studentId_courseId: {
        studentId,
        courseId: ac.courseId,
      },
    },
  });

  if (existingEnroll?.status === EnrollmentStatus.ACTIVE) {
    throw new AppError(
      "ALREADY_ENROLLED",
      "أنت مسجّل بالفعل في هذا الكورس.",
      409,
    );
  }

  const bump = await tx.activationCode.updateMany({
    where: {
      id: ac.id,
      usedCount: ac.usedCount,
      status: ActivationCodeStatus.ACTIVE,
    },
    data: { usedCount: { increment: 1 } },
  });

  if (bump.count !== 1) {
    throw new AppError(
      "CONFLICT",
      "تعذّر إتمام التفعيل، أعد المحاولة.",
      409,
    );
  }

  let enrollment;
  if (existingEnroll) {
    enrollment = await tx.enrollment.update({
      where: { id: existingEnroll.id },
      data: {
        status: EnrollmentStatus.ACTIVE,
        source: EnrollmentSource.ACTIVATION_CODE,
        startedAt: existingEnroll.startedAt ?? new Date(),
      },
    });
  } else {
    enrollment = await tx.enrollment.create({
      data: {
        studentId,
        courseId: ac.courseId,
        source: EnrollmentSource.ACTIVATION_CODE,
        status: EnrollmentStatus.ACTIVE,
        startedAt: new Date(),
      },
    });
  }

  await tx.codeRedemption.create({
    data: {
      activationCodeId: ac.id,
      studentId,
      courseId: ac.courseId,
      ipAddress: input.ipAddress,
      userAgent: input.userAgent,
    },
  });

  return { enrollment, course: ac.course };
}
