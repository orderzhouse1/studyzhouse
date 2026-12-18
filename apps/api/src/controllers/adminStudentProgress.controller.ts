import type { Request, Response } from "express";
import {
  adminProgressReasonBodySchema,
  adminStudentEnrollmentProgressParamsSchema,
  adminStudentLessonProgressParamsSchema,
} from "@studyhouse/shared";

import { AppError } from "../lib/AppError.js";
import * as progressService from "../services/adminStudentProgress.service.js";

function actor(req: Request): { userId: string; role: string } {
  const userId = req.auth?.userId;
  const role = req.auth?.role;
  if (!userId || !role) {
    throw new AppError("UNAUTHORIZED", "يلزم تسجيل الدخول.", 401);
  }
  return { userId, role };
}

export async function getEnrollmentProgressControlHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const params = adminStudentEnrollmentProgressParamsSchema.parse(req.params);
  const data = await progressService.getEnrollmentProgressControl(
    actor(req),
    params.studentId,
    params.enrollmentId,
  );
  res.json({ success: true, data });
}

export async function completeRemainingLessonsHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const params = adminStudentEnrollmentProgressParamsSchema.parse(req.params);
  const body = adminProgressReasonBodySchema.parse(req.body);
  const data = await progressService.completeRemainingLessonsForEnrollment(
    actor(req),
    params.studentId,
    params.enrollmentId,
    body.reason,
    req,
  );
  res.json({ success: true, data });
}

export async function markLessonCompleteHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const params = adminStudentLessonProgressParamsSchema.parse(req.params);
  const body = adminProgressReasonBodySchema.parse(req.body);
  const data = await progressService.markLessonCompleteAdmin(
    actor(req),
    params.studentId,
    params.enrollmentId,
    params.lessonId,
    body.reason,
    req,
  );
  res.json({ success: true, data });
}

export async function revertAdminLessonCompletionHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const params = adminStudentLessonProgressParamsSchema.parse(req.params);
  const body = adminProgressReasonBodySchema.parse(req.body);
  const data = await progressService.revertAdminLessonCompletion(
    actor(req),
    params.studentId,
    params.enrollmentId,
    params.lessonId,
    body.reason,
    req,
  );
  res.json({ success: true, data });
}

export async function grantFinalAccessOverrideHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const params = adminStudentEnrollmentProgressParamsSchema.parse(req.params);
  const body = adminProgressReasonBodySchema.parse(req.body);
  const data = await progressService.grantFinalAssessmentAccessOverride(
    actor(req),
    params.studentId,
    params.enrollmentId,
    body.reason,
    req,
  );
  res.json({ success: true, data });
}

export async function revokeFinalAccessOverrideHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const params = adminStudentEnrollmentProgressParamsSchema.parse(req.params);
  const body = adminProgressReasonBodySchema.parse(req.body);
  const data = await progressService.revokeFinalAssessmentAccessOverride(
    actor(req),
    params.studentId,
    params.enrollmentId,
    body.reason,
    req,
  );
  res.json({ success: true, data });
}
