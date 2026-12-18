import type { Request, Response } from "express";

import {
  assessmentAiEvaluateBodySchema,
  assessmentAiSubmitWithEvaluationBodySchema,
  assessmentIdParamsSchema,
  geminiAssessmentSettingsSchema,
} from "@studyhouse/shared";
import { z } from "zod";

import { AppError } from "../lib/AppError.js";
import * as aiService from "../services/assessmentAiEvaluation.service.js";

function requireUserId(req: Request): string {
  if (!req.auth) {
    throw new AppError("UNAUTHORIZED", "يجب تسجيل الدخول.", 401);
  }
  return req.auth.userId;
}

export async function getStudentGeminiCapabilityHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const studentId = requireUserId(req);
  const { assessmentId } = assessmentIdParamsSchema.parse(req.params);
  const data = await aiService.getStudentGeminiCapability(
    studentId,
    assessmentId,
  );
  res.status(200).json({ success: true, data });
}

export async function evaluateStudentAnswerHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const studentId = requireUserId(req);
  const { assessmentId } = assessmentIdParamsSchema.parse(req.params);
  const body = assessmentAiEvaluateBodySchema.parse(req.body);
  const data = await aiService.evaluateStudentAnswerWithGemini(
    studentId,
    assessmentId,
    body,
  );
  res.status(200).json({ success: true, data });
}

export async function listStudentAiEvaluationsHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const studentId = requireUserId(req);
  const { assessmentId } = assessmentIdParamsSchema.parse(req.params);
  const data = await aiService.listStudentAiEvaluations(studentId, assessmentId);
  res.status(200).json({ success: true, data });
}

export async function submitWithGeminiEvaluationHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const studentId = requireUserId(req);
  const { assessmentId } = assessmentIdParamsSchema.parse(req.params);
  const body = assessmentAiSubmitWithEvaluationBodySchema.parse(req.body);
  const data = await aiService.submitWithGeminiEvaluation(
    studentId,
    assessmentId,
    body,
  );
  res.status(data.created ? 201 : 200).json({ success: true, data });
}

export async function getGeminiSettingsAdminHandler(
  _req: Request,
  res: Response,
): Promise<void> {
  const data = await aiService.getGeminiAssessmentSettings();
  res.status(200).json({ success: true, data });
}

export async function updateGeminiSettingsAdminHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const patch = geminiAssessmentSettingsSchema.partial().parse(req.body);
  const data = await aiService.updateGeminiAssessmentSettingsAdmin(patch);
  res.status(200).json({ success: true, data });
}

export async function listAiEvaluationsAdminHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const { assessmentId } = assessmentIdParamsSchema.parse(req.params);
  const data = await aiService.listAiEvaluationsForAdmin(assessmentId);
  res.status(200).json({ success: true, data });
}

const overrideBodySchema = z.object({
  overrideScore: z.number().min(0).max(1000).nullable().optional(),
  overrideNotes: z.string().max(4000).nullable().optional(),
});

export async function overrideAiEvaluationAdminHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const adminId = requireUserId(req);
  const evaluationId = z.string().min(1).parse(req.params.evaluationId);
  const body = overrideBodySchema.parse(req.body);
  const data = await aiService.overrideAiEvaluationAdmin(
    evaluationId,
    adminId,
    body,
  );
  res.status(200).json({ success: true, data });
}
