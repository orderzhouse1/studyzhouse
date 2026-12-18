import type { Request, Response } from "express";

import type {
  AdminAssessmentAssignmentFilePatchBody,
  AdminAssessmentAssignmentFilesReorderBody,
  AdminAssessmentAssignmentFilesUploadBody,
} from "@studyhouse/shared";
import {
  adminAssessmentAssignmentFileParamsSchema,
  adminAssessmentIdParamsSchema,
} from "@studyhouse/shared";

import { AppError } from "../lib/AppError.js";
import {
  assertManageByAssessmentId,
  streamPdf,
} from "./assessmentAssignmentPdf.controller.js";
import * as assignmentFileService from "../services/assessmentAssignmentFile.service.js";

function requireAuth(req: Request): {
  userId: string;
  role: NonNullable<Request["auth"]>["role"];
} {
  const auth = req.auth;
  if (!auth) {
    throw new AppError("UNAUTHORIZED", "يجب تسجيل الدخول.", 401);
  }
  return { userId: auth.userId, role: auth.role };
}

export async function listAdminAssignmentFilesHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const { assessmentId } = adminAssessmentIdParamsSchema.parse(req.params);
  await assertManageByAssessmentId(req, assessmentId);
  const data = await assignmentFileService.listAdminAssignmentFiles(assessmentId);
  res.status(200).json({ success: true, data });
}

export async function uploadAdminAssignmentFilesHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const auth = requireAuth(req);
  const { assessmentId } = adminAssessmentIdParamsSchema.parse(req.params);
  await assertManageByAssessmentId(req, assessmentId);
  const body = req.body as AdminAssessmentAssignmentFilesUploadBody;
  const data = await assignmentFileService.uploadAssessmentAssignmentFilesAdmin(
    assessmentId,
    body,
    auth.userId,
  );
  res.status(201).json({ success: true, data });
}

export async function downloadAdminAssignmentFileHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const { assessmentId, fileId } = adminAssessmentAssignmentFileParamsSchema.parse(
    req.params,
  );
  await assertManageByAssessmentId(req, assessmentId);
  const file = await assignmentFileService.resolveAdminAssignmentFileDownload(
    assessmentId,
    fileId,
  );
  await streamPdf(res, file);
}

export async function patchAdminAssignmentFileHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const { assessmentId, fileId } = adminAssessmentAssignmentFileParamsSchema.parse(
    req.params,
  );
  await assertManageByAssessmentId(req, assessmentId);
  const body = req.body as AdminAssessmentAssignmentFilePatchBody;
  const data = await assignmentFileService.updateAdminAssignmentFile(
    assessmentId,
    fileId,
    body,
  );
  res.status(200).json({ success: true, data });
}

export async function deleteAdminAssignmentFileHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const { assessmentId, fileId } = adminAssessmentAssignmentFileParamsSchema.parse(
    req.params,
  );
  await assertManageByAssessmentId(req, assessmentId);
  const data = await assignmentFileService.deactivateAdminAssignmentFile(
    assessmentId,
    fileId,
  );
  res.status(200).json({ success: true, data });
}

export async function reorderAdminAssignmentFilesHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const { assessmentId } = adminAssessmentIdParamsSchema.parse(req.params);
  await assertManageByAssessmentId(req, assessmentId);
  const body = req.body as AdminAssessmentAssignmentFilesReorderBody;
  const data = await assignmentFileService.reorderAdminAssignmentFiles(
    assessmentId,
    body,
  );
  res.status(200).json({ success: true, data });
}

export async function listStudentAssignmentFilesHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const auth = requireAuth(req);
  const { assessmentId } = adminAssessmentIdParamsSchema.parse(req.params);
  const data = await assignmentFileService.listStudentAssignmentFiles({
    studentId: auth.userId,
    role: auth.role,
    assessmentId,
  });
  res.status(200).json({ success: true, data });
}

export async function downloadStudentAssignmentFileHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const auth = requireAuth(req);
  const { assessmentId, fileId } = adminAssessmentAssignmentFileParamsSchema.parse(
    req.params,
  );
  const file = await assignmentFileService.resolveStudentAssignmentFileDownload({
    studentId: auth.userId,
    role: auth.role,
    assessmentId,
    fileId,
  });
  await streamPdf(res, file);
}
