import type { Request, Response } from "express";
import type {
  AdminCourseReferralConfigBody,
  AdminReferralCommissionRecoveryBody,
  AdminReferralCommissionReverseBody,
  AdminReferralProgramPatchBody,
  AdminReferralWithdrawalReviewBody,
} from "@studyhouse/shared";
import {
  referralCommissionIdParamsSchema,
  referralCourseIdParamsSchema,
  referralWithdrawalIdParamsSchema,
} from "@studyhouse/shared";

import { AppError } from "../lib/AppError.js";
import * as adminReferralService from "../services/adminReferral.service.js";

function requireActor(req: Request): string {
  const id = req.auth?.userId;
  if (!id) throw new AppError("UNAUTHORIZED", "يجب تسجيل الدخول.", 401);
  return id;
}

export async function getAdminReferralDashboardHandler(
  _req: Request,
  res: Response,
): Promise<void> {
  const data = await adminReferralService.getAdminReferralDashboard();
  res.status(200).json({ success: true, data });
}

export async function listAdminCommissionsHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const q = req.query as Record<string, string | undefined>;
  const data = await adminReferralService.listAdminCommissions({
    status: q.status,
    courseId: q.courseId,
    referrerId: q.referrerId,
    limit: q.limit ? Number(q.limit) : undefined,
  });
  res.status(200).json({ success: true, data: { items: data } });
}

export async function listAdminWithdrawalsHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const status = (req.query as { status?: string }).status;
  const data = await adminReferralService.listAdminWithdrawals(status);
  res.status(200).json({ success: true, data: { items: data } });
}

export async function reviewWithdrawalHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const actorId = requireActor(req);
  const { withdrawalId } = referralWithdrawalIdParamsSchema.parse(req.params);
  const body = req.body as AdminReferralWithdrawalReviewBody;
  const updated = await adminReferralService.reviewWithdrawalRequest({
    withdrawalId,
    action: body.action,
    adminNote: body.adminNote,
    rejectionReason: body.rejectionReason,
    payoutReference: body.payoutReference,
    actorId,
    req,
  });
  res.status(200).json({
    success: true,
    data: {
      id: updated.id,
      status: updated.status,
      paidAt: updated.paidAt?.toISOString() ?? null,
    },
  });
}

export async function patchProgramSettingsHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const actorId = requireActor(req);
  const body = req.body as AdminReferralProgramPatchBody;
  const data = await adminReferralService.patchProgramSettings(
    {
      enabled: body.enabled,
      defaultCommissionRate:
        body.defaultCommissionRate != null
          ? String(body.defaultCommissionRate)
          : undefined,
      attributionWindowDays: body.attributionWindowDays,
      holdingPeriodDays: body.holdingPeriodDays,
      minWithdrawalAmount: body.minWithdrawalAmount,
    },
    actorId,
  );
  res.status(200).json({ success: true, data });
}

export async function upsertCourseConfigHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const actorId = requireActor(req);
  const { courseId } = referralCourseIdParamsSchema.parse(req.params);
  const body = req.body as AdminCourseReferralConfigBody;
  const row = await adminReferralService.upsertCourseReferralConfig({
    courseId,
    isEligible: body.isEligible,
    commissionRate: body.commissionRate,
    maxCommissionRate: body.maxCommissionRate,
    actorId,
  });
  res.status(200).json({
    success: true,
    data: {
      courseId: row.courseId,
      isEligible: row.isEligible,
      commissionRate: row.commissionRate?.toString() ?? null,
      maxCommissionRate: row.maxCommissionRate?.toString() ?? null,
    },
  });
}

export async function reverseCommissionHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const actorId = requireActor(req);
  const { commissionId } = referralCommissionIdParamsSchema.parse(req.params);
  const body = req.body as AdminReferralCommissionReverseBody;
  const data = await adminReferralService.adminReverseCommission({
    commissionId,
    reason: body.reason,
    amount: body.amount,
    actorId,
  });
  res.status(200).json({ success: true, data });
}

export async function recordCommissionRecoveryHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const actorId = requireActor(req);
  const { commissionId } = referralCommissionIdParamsSchema.parse(req.params);
  const body = req.body as AdminReferralCommissionRecoveryBody;
  const data = await adminReferralService.recordPaidCommissionRecovery({
    commissionId,
    recoveryNote: body.recoveryNote,
    recoveryReference: body.recoveryReference,
    actorId,
  });
  res.status(200).json({ success: true, data });
}

export async function listCoursePerformanceHandler(
  _req: Request,
  res: Response,
): Promise<void> {
  const data = await adminReferralService.listPerCoursePerformance();
  res.status(200).json({ success: true, data: { items: data } });
}
