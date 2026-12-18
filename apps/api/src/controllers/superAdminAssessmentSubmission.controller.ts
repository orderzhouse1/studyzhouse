import type { Request, Response } from "express";

import type {
  SuperAdminAssessmentSubmissionReviewBody,
  SuperAdminAssessmentSubmissionsStudentsQuery,
} from "@studyhouse/shared";
import {
  assessmentSubmissionFileKindParamsSchema,
  assessmentSubmissionIdParamsSchema,
  superAdminAssessmentSubmissionStudentParamsSchema,
  superAdminAssessmentSubmissionsStudentsQuerySchema,
} from "@studyhouse/shared";

import { AppError } from "../lib/AppError.js";
import * as superAdminSubmissionService from "../services/superAdminAssessmentSubmission.service.js";

function requireUserId(req: Request): string {
  const auth = req.auth;
  if (!auth) {
    throw new AppError("UNAUTHORIZED", "يجب تسجيل الدخول.", 401);
  }
  return auth.userId;
}

export async function listStudentsWithSubmissionsHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const query = superAdminAssessmentSubmissionsStudentsQuerySchema.parse(
    req.query,
  ) as SuperAdminAssessmentSubmissionsStudentsQuery;
  const data =
    await superAdminSubmissionService.listStudentsWithAssessmentSubmissions(
      query,
    );
  res
    .status(200)
    .json({ success: true, data: { items: data.items }, meta: data.meta });
}

export async function getStudentSubmissionsGroupedHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const { userId } = superAdminAssessmentSubmissionStudentParamsSchema.parse(
    req.params,
  );
  const data =
    await superAdminSubmissionService.getStudentAssessmentSubmissionsGrouped(
      userId,
    );
  res.status(200).json({ success: true, data });
}

export async function reviewAssessmentSubmissionHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const reviewerId = requireUserId(req);
  const { submissionId } = assessmentSubmissionIdParamsSchema.parse(req.params);
  const body = req.body as SuperAdminAssessmentSubmissionReviewBody;
  const data = await superAdminSubmissionService.reviewAssessmentSubmission(
    reviewerId,
    submissionId,
    body,
  );
  res.status(200).json({ success: true, data });
}

export async function downloadAdminSubmissionFileHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const { submissionId, kind } =
    assessmentSubmissionFileKindParamsSchema.parse(req.params);
  const file =
    await superAdminSubmissionService.getAdminSubmissionFileDownload(
      submissionId,
      kind,
    );
  if (file.mode === "redirect") {
    res.redirect(file.url);
    return;
  }
  res.download(file.absolutePath, file.fileName);
}
