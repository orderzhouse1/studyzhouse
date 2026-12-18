import type { Request, Response } from "express";
import { Prisma } from "@prisma/client";

import { AppError } from "../lib/AppError.js";
import {
  assignCourse,
  correctAttribution,
  getCourseOwnerAdminDetail,
  getCourseOwnerPortalSettings,
  listAssignableCourses,
  listCourseOwners,
  listUnattributedSales,
  promoteCourseOwner,
  reactivateCourseOwner,
  reconcileHistoricalSale,
  recordOwnerRefund,
  recordSettlement,
  revokeCourseOwner,
  saveAgreement,
  searchStudentsForPromotion,
  suspendCourseOwner,
  unassignCourse,
  updatePortalSettings,
} from "../services/courseOwner.service.js";

function actor(req: Request): { actorId: string; actorRole: string | undefined } {
  const actorId = req.auth?.userId;
  if (!actorId) throw new AppError("UNAUTHORIZED", "يجب تسجيل الدخول.", 401);
  return { actorId, actorRole: req.auth?.role };
}

export async function listOwners(req: Request, res: Response): Promise<void> {
  const { actorRole } = actor(req);
  const q = (req.validatedQuery as { q?: string } | undefined)?.q ?? (req.query.q as string | undefined);
  const data = await listCourseOwners(actorRole, q);
  res.status(200).json({ success: true, data });
}

export async function searchStudents(req: Request, res: Response): Promise<void> {
  const { actorRole } = actor(req);
  const q = String(req.query.q ?? "");
  const data = await searchStudentsForPromotion(actorRole, q);
  res.status(200).json({ success: true, data });
}

export async function listCourses(req: Request, res: Response): Promise<void> {
  const { actorRole } = actor(req);
  const data = await listAssignableCourses(actorRole);
  res.status(200).json({ success: true, data });
}

export async function ownerDetail(req: Request, res: Response): Promise<void> {
  const { actorRole } = actor(req);
  const userId = String((req.validatedParams as { userId: string }).userId);
  const data = await getCourseOwnerAdminDetail(actorRole, userId);
  res.status(200).json({ success: true, data });
}

export async function promote(req: Request, res: Response): Promise<void> {
  const { actorId, actorRole } = actor(req);
  const body = req.body as { userId: string; reason: string };
  const data = await promoteCourseOwner({ actorId, actorRole, userId: body.userId, reason: body.reason });
  res.status(201).json({ success: true, data });
}

export async function suspend(req: Request, res: Response): Promise<void> {
  const { actorId, actorRole } = actor(req);
  const userId = String((req.validatedParams as { userId: string }).userId);
  const body = req.body as { reason: string };
  await suspendCourseOwner({ actorId, actorRole, userId, reason: body.reason });
  res.status(200).json({ success: true, data: { ok: true } });
}

export async function revoke(req: Request, res: Response): Promise<void> {
  const { actorId, actorRole } = actor(req);
  const userId = String((req.validatedParams as { userId: string }).userId);
  const body = req.body as { reason: string };
  await revokeCourseOwner({ actorId, actorRole, userId, reason: body.reason });
  res.status(200).json({ success: true, data: { ok: true } });
}

export async function reactivate(req: Request, res: Response): Promise<void> {
  const { actorId, actorRole } = actor(req);
  const userId = String((req.validatedParams as { userId: string }).userId);
  const body = req.body as { reason: string };
  await reactivateCourseOwner({ actorId, actorRole, userId, reason: body.reason });
  res.status(200).json({ success: true, data: { ok: true } });
}

export async function assign(req: Request, res: Response): Promise<void> {
  const { actorId, actorRole } = actor(req);
  const userId = String((req.validatedParams as { userId: string }).userId);
  const body = req.body as { courseId: string; reason: string };
  const data = await assignCourse({ actorId, actorRole, userId, courseId: body.courseId, reason: body.reason });
  res.status(201).json({ success: true, data });
}

export async function unassign(req: Request, res: Response): Promise<void> {
  const { actorId, actorRole } = actor(req);
  const params = req.validatedParams as { userId: string; courseId: string };
  const body = req.body as { reason: string };
  await unassignCourse({
    actorId,
    actorRole,
    userId: params.userId,
    courseId: params.courseId,
    reason: body.reason,
  });
  res.status(200).json({ success: true, data: { ok: true } });
}

export async function agreement(req: Request, res: Response): Promise<void> {
  const { actorId, actorRole } = actor(req);
  const userId = String((req.validatedParams as { userId: string }).userId);
  const body = req.body as {
    courseId?: string | null;
    companySourcedOwnerRate: string;
    ownerSourcedOwnerRate: string;
    reason: string;
  };
  const data = await saveAgreement({
    actorId,
    actorRole,
    userId,
    courseId: body.courseId ?? null,
    companySourcedOwnerRate: body.companySourcedOwnerRate,
    ownerSourcedOwnerRate: body.ownerSourcedOwnerRate,
    reason: body.reason,
  });
  res.status(201).json({ success: true, data });
}

export async function unattributed(req: Request, res: Response): Promise<void> {
  const { actorRole } = actor(req);
  const userId = String((req.validatedParams as { userId: string }).userId);
  const data = await listUnattributedSales(actorRole, userId);
  res.status(200).json({ success: true, data });
}

export async function reconcile(req: Request, res: Response): Promise<void> {
  const { actorId, actorRole } = actor(req);
  const userId = String((req.validatedParams as { userId: string }).userId);
  const body = req.body as {
    paymentRequestId?: string;
    appleIapPurchaseId?: string;
    channel: "COMPANY_SOURCED" | "OWNER_SOURCED" | "UNKNOWN";
    applyPayable: boolean;
    companySourcedOwnerRate?: string;
    ownerSourcedOwnerRate?: string;
    evidence: string;
    reason: string;
  };
  const data = await reconcileHistoricalSale({ actorId, actorRole, userId, ...body });
  res.status(201).json({ success: true, data });
}

export async function correct(req: Request, res: Response): Promise<void> {
  const { actorId, actorRole } = actor(req);
  const body = req.body as {
    allocationId: string;
    channel: "COMPANY_SOURCED" | "OWNER_SOURCED";
    evidence: string;
    reason: string;
  };
  await correctAttribution({ actorId, actorRole, ...body });
  res.status(200).json({ success: true, data: { ok: true } });
}

export async function settlement(req: Request, res: Response): Promise<void> {
  const { actorId, actorRole } = actor(req);
  const userId = String((req.validatedParams as { userId: string }).userId);
  const body = req.body as { amount: string; note: string; evidence: string };
  const data = await recordSettlement({ actorId, actorRole, userId, ...body });
  res.status(201).json({ success: true, data });
}

export async function refund(req: Request, res: Response): Promise<void> {
  const { actorId, actorRole } = actor(req);
  const body = req.body as {
    paymentRequestId?: string;
    appleIapPurchaseId?: string;
    amount: string;
    reason: string;
    evidence: string;
  };
  const data = await recordOwnerRefund({
    actorId,
    actorRole,
    paymentRequestId: body.paymentRequestId,
    appleIapPurchaseId: body.appleIapPurchaseId,
    amount: new Prisma.Decimal(body.amount),
    reason: body.reason,
    evidence: body.evidence,
    idempotencyKey: `refund:manual:${body.paymentRequestId ?? body.appleIapPurchaseId}:${body.amount}:${body.reason}`,
    requireAdmin: true,
  });
  res.status(201).json({ success: true, data });
}

export async function getSettings(req: Request, res: Response): Promise<void> {
  actor(req);
  const data = await getCourseOwnerPortalSettings();
  res.status(200).json({ success: true, data });
}

export async function patchSettings(req: Request, res: Response): Promise<void> {
  const { actorId, actorRole } = actor(req);
  const body = req.body as { enabled?: boolean; attributionWindowDays?: number; reason: string };
  const data = await updatePortalSettings({ actorId, actorRole, ...body });
  res.status(200).json({ success: true, data });
}
