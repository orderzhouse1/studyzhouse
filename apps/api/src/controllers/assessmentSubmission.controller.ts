import type { Request, Response } from "express";

import type { AssessmentSubmissionUpsertBody } from "@studyhouse/shared";
import {
  assessmentIdParamsSchema,
  assessmentSubmissionFileKindParamsSchema,
} from "@studyhouse/shared";

import { AppError } from "../lib/AppError.js";
import * as assessmentSubmissionService from "../services/assessmentSubmission.service.js";

function requireStudentId(req: Request): string {
  const auth = req.auth;
  if (!auth) {
    throw new AppError("UNAUTHORIZED", "يجب تسجيل الدخول.", 401);
  }
  return auth.userId;
}

export async function upsertStudentAssessmentSubmissionHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const studentId = requireStudentId(req);
  const { assessmentId } = assessmentIdParamsSchema.parse(req.params);
  const body = req.body as AssessmentSubmissionUpsertBody;
  const data =
    await assessmentSubmissionService.upsertStudentAssessmentSubmission(
      studentId,
      assessmentId,
      body,
    );
  res.status(data.created ? 201 : 200).json({ success: true, data });
}

export async function getStudentAssessmentSubmissionHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const studentId = requireStudentId(req);
  const { assessmentId } = assessmentIdParamsSchema.parse(req.params);
  const data =
    await assessmentSubmissionService.getStudentAssessmentSubmission(
      studentId,
      assessmentId,
    );
  res.status(200).json({ success: true, data });
}

export async function downloadStudentSubmissionFileHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const studentId = requireStudentId(req);
  const { submissionId, kind } =
    assessmentSubmissionFileKindParamsSchema.parse(req.params);
  const file =
    await assessmentSubmissionService.getStudentSubmissionFileDownload(
      studentId,
      submissionId,
      kind,
    );
  if (file.mode === "redirect") {
    res.redirect(file.url);
    return;
  }
  res.download(file.absolutePath, file.fileName);
}
