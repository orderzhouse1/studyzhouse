import type { Request, Response } from "express";

import type {
  AdminAssessmentAuditorPromptPatchBody,
  AdminAssessmentPdfUploadBody,
} from "@studyhouse/shared";
import {
  adminAssessmentIdParamsSchema,
} from "@studyhouse/shared";

import { AppError } from "../lib/AppError.js";
import { assertCanManageCourse } from "../lib/courseAccess.js";
import { prisma } from "../lib/prisma.js";
import * as assignmentPdfService from "../services/assessmentAssignmentPdf.service.js";
import * as auditorPromptService from "../services/assessmentAuditorPrompt.service.js";

function requireAuth(req: Request): { userId: string; role: NonNullable<Request["auth"]>["role"] } {
  const auth = req.auth;
  if (!auth) {
    throw new AppError("UNAUTHORIZED", "يجب تسجيل الدخول.", 401);
  }
  return { userId: auth.userId, role: auth.role };
}

export async function assertManageByAssessmentId(req: Request, assessmentId: string) {
  const assessment = await prisma.assessment.findUnique({
    where: { id: assessmentId },
    select: {
      id: true,
      courseId: true,
      course: { select: { createdById: true } },
    },
  });
  if (!assessment) {
    throw new AppError("NOT_FOUND", "التقييم غير موجود.", 404);
  }
  assertCanManageCourse(req, assessment.course);
  return assessment;
}

function asciiFallbackName(fileName: string): string {
  const ascii = fileName.replace(/[^\x20-\x7E]+/g, "_").replace(/["\\]/g, "_");
  return ascii.trim() || "assignment.pdf";
}

export function streamPdf(
  res: Response,
  file: assignmentPdfService.AssignmentPdfDownload,
): Promise<void> {
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader(
    "Content-Disposition",
    `attachment; filename="${asciiFallbackName(file.downloadName)}"; filename*=UTF-8''${encodeURIComponent(file.downloadName)}`,
  );
  if (file.size) res.setHeader("Content-Length", String(file.size));
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");

  return new Promise<void>((resolve) => {
    file.stream.on("error", () => {
      res.destroy();
      resolve();
    });
    file.stream.on("end", () => resolve());
    file.stream.pipe(res);
  });
}

export async function uploadAssessmentAssignmentPdfAdminHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const { assessmentId } = adminAssessmentIdParamsSchema.parse(req.params);
  await assertManageByAssessmentId(req, assessmentId);
  const body = req.body as AdminAssessmentPdfUploadBody;
  const data = await assignmentPdfService.uploadAssessmentAssignmentPdfAdmin(
    assessmentId,
    body,
  );
  res.status(200).json({ success: true, data });
}

export async function downloadAssessmentAssignmentPdfAdminHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const { assessmentId } = adminAssessmentIdParamsSchema.parse(req.params);
  await assertManageByAssessmentId(req, assessmentId);
  const file =
    await assignmentPdfService.resolveAdminAssignmentPdfDownload(assessmentId);
  await streamPdf(res, file);
}

export async function downloadAssessmentAssignmentPdfStudentHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const auth = requireAuth(req);
  const { assessmentId } = adminAssessmentIdParamsSchema.parse(req.params);
  const file = await assignmentPdfService.resolveStudentAssignmentPdfDownload({
    studentId: auth.userId,
    role: auth.role,
    assessmentId,
  });
  await streamPdf(res, file);
}

export async function getAssessmentAuditorPromptAdminHandler(
  _req: Request,
  res: Response,
): Promise<void> {
  const data = await auditorPromptService.getAssessmentAuditorPromptAdmin();
  res.status(200).json({ success: true, data });
}

export async function patchAssessmentAuditorPromptAdminHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const body = req.body as AdminAssessmentAuditorPromptPatchBody;
  const data = await auditorPromptService.updateAssessmentAuditorPromptAdmin(
    body.promptText,
  );
  res.status(200).json({ success: true, data });
}

export async function getAssessmentAuditorPromptStudentHandler(
  _req: Request,
  res: Response,
): Promise<void> {
  const data =
    await auditorPromptService.getAssessmentAuditorPromptForStudent();
  res.status(200).json({ success: true, data });
}
