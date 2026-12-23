import type { Request, Response } from "express";
import type {
  ReferralBindBody,
  ReferralTrackBody,
  ReferralWithdrawalCreateBody,
} from "@studyhouse/shared";
import {
  referralCodeParamsSchema,
  referralCourseIdParamsSchema,
} from "@studyhouse/shared";

import { AppError } from "../lib/AppError.js";
import { getCoursePricing } from "../lib/coursePricing.js";
import * as referralService from "../services/referral.service.js";
import { getReferralProgramSettings } from "../services/referralProgram.service.js";

function requireStudent(req: Request): string {
  const auth = req.auth;
  if (!auth) throw new AppError("UNAUTHORIZED", "يجب تسجيل الدخول.", 401);
  return auth.userId;
}

export async function getReferralProgramPublicHandler(
  _req: Request,
  res: Response,
): Promise<void> {
  const settings = await getReferralProgramSettings();
  res.status(200).json({
    success: true,
    data: {
      enabled: settings.enabled,
      defaultCommissionRate: settings.defaultCommissionRate,
      attributionWindowDays: settings.attributionWindowDays,
      holdingPeriodDays: settings.holdingPeriodDays,
    },
  });
}

export async function resolveReferralCodePublicHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const { code } = referralCodeParamsSchema.parse(req.params);
  const link = await referralService.resolveReferralCode(code);
  res.status(200).json({
    success: true,
    data: {
      code: link.code,
      course: {
        id: link.course.id,
        title: link.course.title,
        slug: link.course.slug,
        pricingType: link.course.pricingType,
        price: getCoursePricing(link.course).finalPriceAmount,
        currency: link.course.currency,
      },
    },
  });
}

export async function trackReferralHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const body = req.body as ReferralTrackBody;
  const referredUserId = req.auth?.userId ?? null;
  const result = await referralService.trackReferralAttribution({
    code: body.code,
    visitorKey: body.visitorKey,
    referredUserId,
  });
  res.status(200).json({ success: true, data: result });
}

export async function bindVisitorHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const studentId = requireStudent(req);
  const body = req.body as ReferralBindBody;
  const result = await referralService.bindVisitorAttributionsToUser(
    body.visitorKey,
    studentId,
  );
  res.status(200).json({ success: true, data: result });
}

export async function getReferralDashboardHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const studentId = requireStudent(req);
  const [settings, balances, eligibleCourses, commissions] = await Promise.all([
    getReferralProgramSettings(),
    referralService.getStudentReferralBalances(studentId),
    referralService.listStudentEligibleShareCourses(studentId),
    referralService.listStudentCommissions(studentId),
  ]);
  res.status(200).json({
    success: true,
    data: {
      program: {
        enabled: settings.enabled,
        defaultCommissionRate: settings.defaultCommissionRate,
        holdingPeriodDays: settings.holdingPeriodDays,
        minWithdrawalAmount: settings.minWithdrawalAmount,
      },
      balances,
      eligibleCourses,
      commissions,
    },
  });
}

export async function getCourseReferralLinkHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const studentId = requireStudent(req);
  const { courseId } = referralCourseIdParamsSchema.parse(req.params);
  const data = await referralService.getOrCreateCourseReferralLink(
    studentId,
    courseId,
  );
  res.status(200).json({ success: true, data });
}

export async function createWithdrawalHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const studentId = requireStudent(req);
  const body = req.body as ReferralWithdrawalCreateBody;
  const data = await referralService.submitWithdrawalRequest({
    studentId,
    amount: body.amount,
    payoutMethod: body.payoutMethod,
    payoutDetails: body.payoutDetails,
    studentNote: body.studentNote,
  });
  res.status(201).json({ success: true, data });
}
