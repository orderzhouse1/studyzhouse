import type { Request, Response } from "express";

import { AppError } from "../lib/AppError.js";
import {
  captureOwnerReferral,
  getCourseOwnerPortalSettings,
  getOwnerDashboard,
} from "../services/courseOwner.service.js";

export async function captureAttribution(req: Request, res: Response): Promise<void> {
  const body = req.body as { token: string; courseSlug: string };
  const result = await captureOwnerReferral(req, res, body);
  res.status(201).json({ success: true, data: result });
}

export async function ownerDashboard(req: Request, res: Response): Promise<void> {
  const userId = req.auth?.userId;
  if (!userId) throw new AppError("UNAUTHORIZED", "يجب تسجيل الدخول.", 401);
  const query = req.validatedQuery as { courseId?: string; from?: string; to?: string } | undefined;
  const params = (query ?? req.query) as { courseId?: string; from?: string; to?: string };
  const data = await getOwnerDashboard({
    userId,
    courseId: params.courseId,
    from: params.from ? new Date(params.from) : undefined,
    to: params.to ? new Date(params.to) : undefined,
  });
  res.status(200).json({ success: true, data });
}

export async function ownerPortalStatus(_req: Request, res: Response): Promise<void> {
  const settings = await getCourseOwnerPortalSettings();
  res.status(200).json({
    success: true,
    data: { enabled: settings.enabled, attributionWindowDays: settings.attributionWindowDays },
  });
}
