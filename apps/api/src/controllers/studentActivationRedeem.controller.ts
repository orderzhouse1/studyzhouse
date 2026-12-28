import type { Request, Response } from "express";
import { AppError } from "../lib/AppError.js";
import {
  hashActivationCode,
  normalizeActivationCode,
} from "../lib/activationCodeCrypto.js";
import { prisma } from "../lib/prisma.js";
import { redeemActivationCodeInTx } from "../services/activationRedemption.service.js";
import { writeAuditLog } from "../services/audit.service.js";
import { createNotification } from "../services/notification.service.js";
import { syncAutomaticQualificationSafe } from "../services/qualification.service.js";
import type { StudentActivationRedeemBody } from "@studyhouse/shared";

function clientIp(req: Request): string | undefined {
  const xf = req.headers["x-forwarded-for"];
  if (typeof xf === "string" && xf.length > 0) {
    return xf.split(",")[0]?.trim();
  }
  return req.ip;
}

export async function redeemActivationCodeStudent(
  req: Request,
  res: Response,
): Promise<void> {
  const studentId = req.auth!.userId;
  const body = req.body as StudentActivationRedeemBody;

  const normalized = normalizeActivationCode(body.code);
  const hash = hashActivationCode(normalized);

  const row = await prisma.activationCode.findUnique({
    where: { codeHash: hash },
    include: { course: true },
  });

  if (!row) {
    await writeAuditLog({
      actorId: studentId,
      action: "ACTIVATION_CODE_REDEEM_FAILED",
      entityType: "ActivationCode",
      entityId: null,
      metadata: { reason: "not_found" },
      req,
    });
    throw new AppError(
      "INVALID_CODE",
      "كود التفعيل غير صالح أو منتهٍ.",
      400,
    );
  }

  try {
    const out = await prisma.$transaction(async (tx) => {
      return redeemActivationCodeInTx(tx, {
        activationCodeId: row.id,
        studentId,
        courseId: body.courseId,
        ipAddress: clientIp(req),
        userAgent: typeof req.headers["user-agent"] === "string" ? req.headers["user-agent"] : undefined,
      });
    });

    await writeAuditLog({
      actorId: studentId,
      action: "ACTIVATION_CODE_REDEEMED",
      entityType: "ActivationCode",
      entityId: row.id,
      metadata: { courseId: row.courseId },
      req,
    });

    await syncAutomaticQualificationSafe(row.courseId, [studentId]);
    await createNotification({
      userId: studentId,
      type: "ACTIVATION_CODE_REDEEMED",
      title: "تم تفعيل الكورس",
      body: "تم تفعيل الكورس باستخدام كود التفعيل.",
      actionUrl: `/learn/${out.course.slug}`,
      metadata: { courseId: out.course.id, courseSlug: out.course.slug },
    });

    res.status(200).json({
      success: true,
      data: {
        course: {
          id: out.course.id,
          title: out.course.title,
          slug: out.course.slug,
          pricingType: out.course.pricingType,
        },
        enrollment: {
          id: out.enrollment.id,
          status: out.enrollment.status,
        },
      },
    });
  } catch (e) {
    if (e instanceof AppError) {
      await writeAuditLog({
        actorId: studentId,
        action: "ACTIVATION_CODE_REDEEM_FAILED",
        entityType: "ActivationCode",
        entityId: row.id,
        metadata: { code: e.code },
        req,
      });
    }
    throw e;
  }
}
