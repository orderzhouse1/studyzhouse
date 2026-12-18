import type { Request, Response } from "express";

import type {
  AdminAssessmentChoiceCreateBody,
  AdminAssessmentChoicePatchBody,
  AdminAssessmentOverrideBody,
  AdminAssessmentPatchBody,
  AdminAssessmentQuestionCreateBody,
  AdminAssessmentQuestionPatchBody,
  AdminAssessmentReorderBody,
  AdminAssessmentStatusBody,
  AdminAssessmentAttemptsQuery,
  AdminCourseFinalUpsertBody,
  AdminLessonQuizUpsertBody,
} from "@studyhouse/shared";
import {
  adminAssessmentAttemptIdParamsSchema,
  adminAssessmentAttemptsQuerySchema,
  adminAssessmentChoiceIdParamsSchema,
  adminAssessmentIdParamsSchema,
  adminAssessmentQuestionIdParamsSchema,
  adminCourseParamsSchema,
  adminLessonIdParamsSchema,
} from "@studyhouse/shared";

import { AppError } from "../lib/AppError.js";
import { assertCanManageCourse } from "../lib/courseAccess.js";
import { prisma } from "../lib/prisma.js";
import { writeAuditLog } from "../services/audit.service.js";
import * as adminAssessmentService from "../services/adminAssessment.service.js";

function requireAdminId(req: Request): string {
  const auth = req.auth;
  if (!auth) {
    throw new AppError("UNAUTHORIZED", "يجب تسجيل الدخول.", 401);
  }
  return auth.userId;
}

async function assertManageByCourseId(req: Request, courseId: string) {
  const course = await prisma.course.findUnique({
    where: { id: courseId },
    select: { id: true, createdById: true },
  });
  if (!course) {
    throw new AppError("NOT_FOUND", "الكورس غير موجود.", 404);
  }
  assertCanManageCourse(req, course);
  return course;
}

async function assertManageByAssessmentId(req: Request, assessmentId: string) {
  const assessment = await prisma.assessment.findUnique({
    where: { id: assessmentId },
    select: { id: true, courseId: true, course: { select: { createdById: true } } },
  });
  if (!assessment) {
    throw new AppError("NOT_FOUND", "التقييم غير موجود.", 404);
  }
  assertCanManageCourse(req, assessment.course);
  return assessment;
}

async function assertManageByQuestionId(req: Request, questionId: string) {
  const question = await prisma.assessmentQuestion.findUnique({
    where: { id: questionId },
    select: {
      id: true,
      assessmentId: true,
      assessment: {
        select: {
          courseId: true,
          course: { select: { createdById: true } },
        },
      },
    },
  });
  if (!question) {
    throw new AppError("NOT_FOUND", "السؤال غير موجود.", 404);
  }
  assertCanManageCourse(req, question.assessment.course);
  return question;
}

async function assertManageByChoiceId(req: Request, choiceId: string) {
  const choice = await prisma.assessmentChoice.findUnique({
    where: { id: choiceId },
    select: {
      id: true,
      questionId: true,
      question: {
        select: {
          assessmentId: true,
          assessment: {
            select: {
              courseId: true,
              course: { select: { createdById: true } },
            },
          },
        },
      },
    },
  });
  if (!choice) {
    throw new AppError("NOT_FOUND", "الخيار غير موجود.", 404);
  }
  assertCanManageCourse(req, choice.question.assessment.course);
  return choice;
}

export async function listCourseAssessmentsAdminHandler(
  req: Request,
  res: Response,
): Promise<void> {
  requireAdminId(req);
  const { courseId } = adminCourseParamsSchema.parse(req.params);
  await assertManageByCourseId(req, courseId);
  const data = await adminAssessmentService.listCourseAssessmentsAdmin(courseId);
  res.status(200).json({ success: true, data });
}

export async function getAssessmentAdminHandler(
  req: Request,
  res: Response,
): Promise<void> {
  requireAdminId(req);
  const { assessmentId } = adminAssessmentIdParamsSchema.parse(req.params);
  await assertManageByAssessmentId(req, assessmentId);
  const data = await adminAssessmentService.getAssessmentAdmin(assessmentId);
  res.status(200).json({ success: true, data });
}

export async function upsertCourseFinalAdminHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const actorId = requireAdminId(req);
  const { courseId } = adminCourseParamsSchema.parse(req.params);
  await assertManageByCourseId(req, courseId);
  const body = req.body as AdminCourseFinalUpsertBody;
  const data = await adminAssessmentService.upsertCourseFinalAdmin(
    courseId,
    body,
  );

  await writeAuditLog({
    actorId,
    action: data.created
      ? "ASSESSMENT_COURSE_FINAL_CREATE"
      : "ASSESSMENT_COURSE_FINAL_UPDATE",
    entityType: "Assessment",
    entityId: data.assessment.id,
    metadata: { courseId, scope: "COURSE_FINAL" },
    afterJson: { title: data.assessment.title, isEnabled: data.assessment.isEnabled },
    req,
  });

  res.status(data.created ? 201 : 200).json({ success: true, data });
}

export async function upsertLessonQuizAdminHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const actorId = requireAdminId(req);
  const { lessonId } = adminLessonIdParamsSchema.parse(req.params);
  const lesson = await prisma.lesson.findUnique({
    where: { id: lessonId },
    select: {
      id: true,
      courseId: true,
      course: { select: { createdById: true } },
    },
  });
  if (!lesson) {
    throw new AppError("NOT_FOUND", "الدرس غير موجود.", 404);
  }
  assertCanManageCourse(req, lesson.course);

  const body = req.body as AdminLessonQuizUpsertBody;
  const data = await adminAssessmentService.upsertLessonQuizAdmin(
    lessonId,
    body,
  );

  await writeAuditLog({
    actorId,
    action: data.created
      ? "ASSESSMENT_LESSON_QUIZ_CREATE"
      : "ASSESSMENT_LESSON_QUIZ_UPDATE",
    entityType: "Assessment",
    entityId: data.assessment.id,
    metadata: {
      courseId: data.courseId,
      lessonId,
      scope: "LESSON_QUIZ",
    },
    afterJson: { title: data.assessment.title, isEnabled: data.assessment.isEnabled },
    req,
  });

  res.status(data.created ? 201 : 200).json({ success: true, data });
}

export async function patchAssessmentAdminHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const actorId = requireAdminId(req);
  const { assessmentId } = adminAssessmentIdParamsSchema.parse(req.params);
  await assertManageByAssessmentId(req, assessmentId);
  const body = req.body as AdminAssessmentPatchBody;
  const data = await adminAssessmentService.patchAssessmentAdmin(
    assessmentId,
    body,
  );

  await writeAuditLog({
    actorId,
    action: "ASSESSMENT_UPDATE",
    entityType: "Assessment",
    entityId: assessmentId,
    metadata: { courseId: data.assessment.courseId },
    afterJson: body,
    req,
  });

  res.status(200).json({ success: true, data });
}

export async function setAssessmentStatusAdminHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const actorId = requireAdminId(req);
  const { assessmentId } = adminAssessmentIdParamsSchema.parse(req.params);
  await assertManageByAssessmentId(req, assessmentId);
  const body = req.body as AdminAssessmentStatusBody;
  const data = await adminAssessmentService.setAssessmentStatusAdmin(
    assessmentId,
    body.isEnabled,
  );

  await writeAuditLog({
    actorId,
    action: body.isEnabled ? "ASSESSMENT_ENABLE" : "ASSESSMENT_DISABLE",
    entityType: "Assessment",
    entityId: assessmentId,
    metadata: { courseId: data.assessment.courseId },
    afterJson: { isEnabled: body.isEnabled },
    req,
  });

  res.status(200).json({ success: true, data });
}

export async function createQuestionAdminHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const actorId = requireAdminId(req);
  const { assessmentId } = adminAssessmentIdParamsSchema.parse(req.params);
  await assertManageByAssessmentId(req, assessmentId);
  const body = req.body as AdminAssessmentQuestionCreateBody;
  const data = await adminAssessmentService.createQuestionAdmin(
    assessmentId,
    body,
  );

  await writeAuditLog({
    actorId,
    action: "ASSESSMENT_QUESTION_CREATE",
    entityType: "AssessmentQuestion",
    entityId: data.question.id,
    metadata: { assessmentId },
    afterJson: {
      questionType: data.question.questionType,
      points: data.question.points,
    },
    req,
  });

  res.status(201).json({ success: true, data });
}

export async function patchQuestionAdminHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const actorId = requireAdminId(req);
  const { questionId } = adminAssessmentQuestionIdParamsSchema.parse(
    req.params,
  );
  await assertManageByQuestionId(req, questionId);
  const body = req.body as AdminAssessmentQuestionPatchBody;
  const data = await adminAssessmentService.patchQuestionAdmin(
    questionId,
    body,
  );

  await writeAuditLog({
    actorId,
    action: "ASSESSMENT_QUESTION_UPDATE",
    entityType: "AssessmentQuestion",
    entityId: questionId,
    afterJson: body,
    req,
  });

  res.status(200).json({ success: true, data });
}

export async function deleteQuestionAdminHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const actorId = requireAdminId(req);
  const { questionId } = adminAssessmentQuestionIdParamsSchema.parse(
    req.params,
  );
  await assertManageByQuestionId(req, questionId);
  const data = await adminAssessmentService.deleteQuestionAdmin(questionId);

  await writeAuditLog({
    actorId,
    action: data.softDisabled
      ? "ASSESSMENT_QUESTION_SOFT_DISABLE"
      : "ASSESSMENT_QUESTION_DELETE",
    entityType: "AssessmentQuestion",
    entityId: questionId,
    afterJson: data,
    req,
  });

  res.status(200).json({ success: true, data });
}

export async function createChoiceAdminHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const actorId = requireAdminId(req);
  const { questionId } = adminAssessmentQuestionIdParamsSchema.parse(
    req.params,
  );
  await assertManageByQuestionId(req, questionId);
  const body = req.body as AdminAssessmentChoiceCreateBody;
  const data = await adminAssessmentService.createChoiceAdmin(questionId, body);

  await writeAuditLog({
    actorId,
    action: "ASSESSMENT_CHOICE_CREATE",
    entityType: "AssessmentChoice",
    entityId: data.choice.id,
    metadata: { questionId },
    afterJson: {
      isCorrect: data.choice.isCorrect,
      sortOrder: data.choice.sortOrder,
    },
    req,
  });

  res.status(201).json({ success: true, data });
}

export async function patchChoiceAdminHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const actorId = requireAdminId(req);
  const { choiceId } = adminAssessmentChoiceIdParamsSchema.parse(req.params);
  await assertManageByChoiceId(req, choiceId);
  const body = req.body as AdminAssessmentChoicePatchBody;
  const data = await adminAssessmentService.patchChoiceAdmin(choiceId, body);

  await writeAuditLog({
    actorId,
    action: "ASSESSMENT_CHOICE_UPDATE",
    entityType: "AssessmentChoice",
    entityId: choiceId,
    afterJson: body,
    req,
  });

  res.status(200).json({ success: true, data });
}

export async function deleteChoiceAdminHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const actorId = requireAdminId(req);
  const { choiceId } = adminAssessmentChoiceIdParamsSchema.parse(req.params);
  await assertManageByChoiceId(req, choiceId);
  const data = await adminAssessmentService.deleteChoiceAdmin(choiceId);

  await writeAuditLog({
    actorId,
    action: "ASSESSMENT_CHOICE_DELETE",
    entityType: "AssessmentChoice",
    entityId: choiceId,
    afterJson: data,
    req,
  });

  res.status(200).json({ success: true, data });
}

export async function reorderAssessmentAdminHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const actorId = requireAdminId(req);
  const { assessmentId } = adminAssessmentIdParamsSchema.parse(req.params);
  await assertManageByAssessmentId(req, assessmentId);
  const body = req.body as AdminAssessmentReorderBody;
  const data = await adminAssessmentService.reorderAssessmentAdmin(
    assessmentId,
    body,
  );

  await writeAuditLog({
    actorId,
    action: "ASSESSMENT_REORDER",
    entityType: "Assessment",
    entityId: assessmentId,
    afterJson: {
      orderedQuestionIds: body.orderedQuestionIds,
      choiceOrders: body.choiceOrders ?? null,
    },
    req,
  });

  res.status(200).json({ success: true, data });
}

export async function getCourseFinalAssessmentAdminHandler(
  req: Request,
  res: Response,
): Promise<void> {
  requireAdminId(req);
  const { courseId } = adminCourseParamsSchema.parse(req.params);
  await assertManageByCourseId(req, courseId);
  const data =
    await adminAssessmentService.getCourseFinalAssessmentAdmin(courseId);
  res.status(200).json({ success: true, data });
}

export async function patchCourseFinalAssessmentAdminHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const actorId = requireAdminId(req);
  const { courseId } = adminCourseParamsSchema.parse(req.params);
  await assertManageByCourseId(req, courseId);
  const body = req.body as AdminCourseFinalUpsertBody;
  const data = await adminAssessmentService.upsertCourseFinalAdmin(
    courseId,
    body,
  );
  await writeAuditLog({
    actorId,
    action: data.created
      ? "ASSESSMENT_COURSE_FINAL_CREATE"
      : "ASSESSMENT_COURSE_FINAL_UPDATE",
    entityType: "Assessment",
    entityId: data.assessment.id,
    metadata: { courseId, scope: "COURSE_FINAL" },
    afterJson: {
      title: data.assessment.title,
      isEnabled: data.assessment.isEnabled,
    },
    req,
  });
  res.status(data.created ? 201 : 200).json({ success: true, data });
}

export async function getLessonAssessmentAdminHandler(
  req: Request,
  res: Response,
): Promise<void> {
  requireAdminId(req);
  const { lessonId } = adminLessonIdParamsSchema.parse(req.params);
  const lesson = await prisma.lesson.findUnique({
    where: { id: lessonId },
    select: {
      id: true,
      course: { select: { createdById: true } },
    },
  });
  if (!lesson) {
    throw new AppError("NOT_FOUND", "الدرس غير موجود.", 404);
  }
  assertCanManageCourse(req, lesson.course);
  const data = await adminAssessmentService.getLessonAssessmentAdmin(lessonId);
  res.status(200).json({ success: true, data });
}

export async function patchLessonAssessmentAdminHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const actorId = requireAdminId(req);
  const { lessonId } = adminLessonIdParamsSchema.parse(req.params);
  const lesson = await prisma.lesson.findUnique({
    where: { id: lessonId },
    select: {
      id: true,
      courseId: true,
      course: { select: { createdById: true } },
    },
  });
  if (!lesson) {
    throw new AppError("NOT_FOUND", "الدرس غير موجود.", 404);
  }
  assertCanManageCourse(req, lesson.course);
  const body = req.body as AdminLessonQuizUpsertBody;
  const data = await adminAssessmentService.upsertLessonQuizAdmin(
    lessonId,
    body,
  );
  await writeAuditLog({
    actorId,
    action: data.created
      ? "ASSESSMENT_LESSON_QUIZ_CREATE"
      : "ASSESSMENT_LESSON_QUIZ_UPDATE",
    entityType: "Assessment",
    entityId: data.assessment.id,
    metadata: {
      courseId: data.courseId,
      lessonId,
      scope: "LESSON_QUIZ",
    },
    afterJson: {
      title: data.assessment.title,
      isEnabled: data.assessment.isEnabled,
    },
    req,
  });
  res.status(data.created ? 201 : 200).json({ success: true, data });
}

export async function listAssessmentQuestionsAdminHandler(
  req: Request,
  res: Response,
): Promise<void> {
  requireAdminId(req);
  const { assessmentId } = adminAssessmentIdParamsSchema.parse(req.params);
  await assertManageByAssessmentId(req, assessmentId);
  const data =
    await adminAssessmentService.listAssessmentQuestionsAdmin(assessmentId);
  res.status(200).json({ success: true, data });
}

export async function listAssessmentAttemptsAdminHandler(
  req: Request,
  res: Response,
): Promise<void> {
  requireAdminId(req);
  const { assessmentId } = adminAssessmentIdParamsSchema.parse(req.params);
  await assertManageByAssessmentId(req, assessmentId);
  const query = adminAssessmentAttemptsQuerySchema.parse(
    req.validatedQuery ?? req.query,
  ) as AdminAssessmentAttemptsQuery;
  const data = await adminAssessmentService.listAssessmentAttemptsAdmin(
    assessmentId,
    query,
  );
  res.status(200).json({ success: true, data });
}

export async function getAssessmentAttemptAdminHandler(
  req: Request,
  res: Response,
): Promise<void> {
  requireAdminId(req);
  const { attemptId } = adminAssessmentAttemptIdParamsSchema.parse(req.params);
  const data =
    await adminAssessmentService.getAssessmentAttemptAdmin(attemptId);
  await assertManageByCourseId(req, data.assessment.courseId);
  res.status(200).json({ success: true, data });
}

export async function overrideAssessmentAttemptAdminHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const actorId = requireAdminId(req);
  const { attemptId } = adminAssessmentAttemptIdParamsSchema.parse(req.params);
  const body = req.body as AdminAssessmentOverrideBody;
  const preview =
    await adminAssessmentService.getAssessmentAttemptAdmin(attemptId);
  await assertManageByCourseId(req, preview.assessment.courseId);
  const data = await adminAssessmentService.overrideAssessmentAttemptAdmin({
    attemptId,
    body,
    actorId,
    req,
  });
  res.status(200).json({ success: true, data });
}
