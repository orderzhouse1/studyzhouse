import type { Request, Response } from "express";

import type { AssessmentSubmitBody } from "@studyhouse/shared";
import {
  assessmentAttemptIdParamsSchema,
  assessmentIdParamsSchema,
  lessonIdParamsSchema,
  studentCourseIdParamsSchema,
} from "@studyhouse/shared";

import { AppError } from "../lib/AppError.js";
import {
  getAssessmentAttemptForStudent,
  getAssessmentAttemptResultForStudent,
  getCourseAssessmentsProgress,
  getCourseFinalAssessmentForStudent,
  getLessonAssessmentForStudent,
  startAssessmentAttempt,
  submitAssessmentAttempt,
} from "../services/studentAssessment.service.js";

function requireStudentId(req: Request): string {
  const auth = req.auth;
  if (!auth) {
    throw new AppError("UNAUTHORIZED", "يجب تسجيل الدخول.", 401);
  }
  return auth.userId;
}

export async function getCourseAssessmentsProgressHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const studentId = requireStudentId(req);
  const { courseId } = studentCourseIdParamsSchema.parse(req.params);
  const data = await getCourseAssessmentsProgress(studentId, courseId);
  res.status(200).json({ success: true, data });
}

export async function getLessonAssessmentHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const studentId = requireStudentId(req);
  const { lessonId } = lessonIdParamsSchema.parse(req.params);
  const data = await getLessonAssessmentForStudent(studentId, lessonId);
  res.status(200).json({ success: true, data });
}

export async function getCourseFinalAssessmentHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const studentId = requireStudentId(req);
  const { courseId } = studentCourseIdParamsSchema.parse(req.params);
  const data = await getCourseFinalAssessmentForStudent(studentId, courseId);
  res.status(200).json({ success: true, data });
}

export async function startAssessmentAttemptHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const studentId = requireStudentId(req);
  const { assessmentId } = assessmentIdParamsSchema.parse(req.params);
  const data = await startAssessmentAttempt(studentId, assessmentId);
  res.status(data.reused ? 200 : 201).json({ success: true, data });
}

export async function getAssessmentAttemptHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const studentId = requireStudentId(req);
  const { attemptId } = assessmentAttemptIdParamsSchema.parse(req.params);
  const data = await getAssessmentAttemptForStudent(studentId, attemptId);
  res.status(200).json({ success: true, data });
}

export async function submitAssessmentAttemptHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const studentId = requireStudentId(req);
  const { attemptId } = assessmentAttemptIdParamsSchema.parse(req.params);
  const body = req.body as AssessmentSubmitBody;
  const data = await submitAssessmentAttempt(
    studentId,
    attemptId,
    body.answers,
  );
  res.status(200).json({ success: true, data });
}

export async function getAssessmentAttemptResultHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const studentId = requireStudentId(req);
  const { attemptId } = assessmentAttemptIdParamsSchema.parse(req.params);
  const data = await getAssessmentAttemptResultForStudent(
    studentId,
    attemptId,
  );
  res.status(200).json({ success: true, data });
}
