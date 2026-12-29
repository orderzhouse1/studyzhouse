import { publicCourseWhere } from "../lib/courseVisibility.js";
import type { Request, Response } from "express";
import {
  CourseStatus,
  EnrollmentStatus,
  PaymentMethod,
  PaymentRequestStatus,
  PricingType,
  Prisma,
} from "@prisma/client";

import { AppError } from "../lib/AppError.js";
import {
  coursePricingSelect,
  getAmountDue,
  getCoursePricing,
} from "../lib/coursePricing.js";
import { loadPlatformSettings } from "../lib/platformSettings.js";
import { savePaymentProofBase64 } from "../lib/paymentProofStorage.js";
import { prisma } from "../lib/prisma.js";
import {
  COURSE_OWNER_VISITOR_COOKIE_NAME,
  type StudentPaymentRequestCreateBody,
} from "@studyhouse/shared";

export async function getStudentPaymentInfo(
  _req: Request,
  res: Response,
): Promise<void> {
  const settings = await loadPlatformSettings();
  res.status(200).json({
    success: true,
    data: {
      cliqAlias: settings.cliqAlias,
      cliqInstructions: settings.cliqInstructions,
    },
  });
}

export async function createPaymentRequestStudent(
  req: Request,
  res: Response,
): Promise<void> {
  const studentId = req.auth!.userId;
  const body = req.body as StudentPaymentRequestCreateBody;

  const course = await prisma.course.findFirst({
    where: { id: body.courseId, ...publicCourseWhere() },
  });

  if (!course) {
    throw new AppError(
      "COURSE_NOT_FOUND",
      "الكورس غير متاح أو غير منشور.",
      404,
    );
  }

  if (course.pricingType !== PricingType.PAID) {
    throw new AppError(
      "NOT_PAID_COURSE",
      "هذا الكورس مجاني — لا حاجة لطلب دفع.",
      400,
    );
  }

  const pricing = getCoursePricing(course);
  const amountDue = getAmountDue(course);
  if (amountDue === null) {
    throw new AppError(
      "INVALID_COURSE_PRICE",
      "سعر الكورس غير محدّد.",
      400,
    );
  }

  const existingEnroll = await prisma.enrollment.findUnique({
    where: {
      studentId_courseId: {
        studentId,
        courseId: course.id,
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

  const pendingDuplicate = await prisma.paymentRequest.findFirst({
    where: {
      studentId,
      courseId: course.id,
      status: PaymentRequestStatus.PENDING,
    },
  });

  if (pendingDuplicate) {
    throw new AppError(
      "PENDING_EXISTS",
      "لديك طلب دفع قيد المراجعة لهذا الكورس.",
      409,
    );
  }

  // The server owns the price. The submitted amount is only an acknowledgement of
  // what the student was shown, so a stale or edited price is refused, not stored.
  if (!amountDue.equals(new Prisma.Decimal(body.paidAmount))) {
    throw new AppError(
      "PRICE_CHANGED",
      `المبلغ المرسل لا يطابق سعر الكورس الحالي (${pricing.finalPriceAmount} ${course.currency}). حدّث الصفحة وتأكد من المبلغ قبل الإرسال، وإن كنت قد حوّلت مبلغًا مختلفًا فتواصل مع الدعم.`,
      409,
      {
        amountDue: pricing.finalPriceAmount,
        originalPriceAmount: pricing.originalPriceAmount,
        discountPercent: pricing.discountPercent,
        currency: course.currency,
      },
    );
  }

  let proofImageUrl: string | null = null;
  if (body.proofImageBase64) {
    proofImageUrl = await savePaymentProofBase64(body.proofImageBase64);
  }

  const ref = body.paymentReference?.trim() ?? "";
  const note = body.note?.trim() ?? "";

  let referralAttributionId: string | null = null;
  let courseOwnerAttributionId: string | null = null;
  const referralCode = body.referralCode?.trim() || null;
  try {
    const { resolveCourseOwnerAttribution } = await import(
      "../services/courseOwner.service.js"
    );
    const visitor = req.cookies?.[COURSE_OWNER_VISITOR_COOKIE_NAME];
    courseOwnerAttributionId = await resolveCourseOwnerAttribution({
      courseId: course.id,
      userId: studentId,
      visitorKey: typeof visitor === "string" ? visitor : null,
    });
  } catch {
    courseOwnerAttributionId = null;
  }
  if (referralCode) {
    try {
      const { trackReferralAttribution } = await import(
        "../services/referral.service.js"
      );
      const tracked = await trackReferralAttribution({
        code: referralCode,
        referredUserId: studentId,
        preferCheckoutCode: true,
      });
      if (tracked.tracked) {
        referralAttributionId = tracked.attributionId;
      }
    } catch {
      // Invalid referral codes must not block payment submission.
    }
  }

  const row = await prisma.paymentRequest.create({
    data: {
      studentId,
      courseId: course.id,
      amount: amountDue,
      listPrice: pricing.originalPriceAmount,
      discountPercent: pricing.discountPercent,
      currency: course.currency,
      method: PaymentMethod.CLIQ,
      status: PaymentRequestStatus.PENDING,
      transactionReference: ref.length >= 4 ? ref : null,
      proofImageUrl,
      studentNote: note.length > 0 ? note : null,
      payerName: body.payerName?.trim() ? body.payerName.trim() : null,
      payerPhone: body.payerPhone?.trim() ? body.payerPhone.trim() : null,
      referralCode,
      referralAttributionId,
      courseOwnerAttributionId,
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
  });

  res.status(201).json({
    success: true,
    data: {
      id: row.id,
      status: row.status,
      paidAmount: row.amount.toString(),
      currency: row.currency,
      paymentReference: row.transactionReference,
      course: {
        id: row.course.id,
        title: row.course.title,
        slug: row.course.slug,
        pricingType: row.course.pricingType,
        coursePrice: pricing.finalPriceAmount,
        originalPriceAmount: pricing.originalPriceAmount,
        discountPercent: pricing.discountPercent,
        currency: row.course.currency,
      },
      createdAt: row.createdAt.toISOString(),
    },
  });
}

export async function listPaymentRequestsStudent(
  req: Request,
  res: Response,
): Promise<void> {
  const studentId = req.auth!.userId;

  const rows = await prisma.paymentRequest.findMany({
    where: { studentId },
    include: {
      course: {
        select: {
          id: true,
          title: true,
          slug: true,
          pricingType: true,
        },
      },
    },
    orderBy: { createdAt: "desc" },
  });

  res.status(200).json({
    success: true,
    data: {
      items: rows.map((r) => ({
        id: r.id,
        status: r.status,
        paidAmount: r.amount.toString(),
        currency: r.currency,
        paymentReference: r.transactionReference,
        course: r.course,
        createdAt: r.createdAt.toISOString(),
        reviewedAt: r.reviewedAt?.toISOString() ?? null,
        rejectionReason: r.rejectionReason,
      })),
    },
  });
}
