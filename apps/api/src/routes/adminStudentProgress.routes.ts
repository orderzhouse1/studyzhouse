import { Router } from "express";
import {
  adminProgressReasonBodySchema,
  adminStudentEnrollmentProgressParamsSchema,
  adminStudentLessonProgressParamsSchema,
} from "@studyhouse/shared";

import * as ctrl from "../controllers/adminStudentProgress.controller.js";
import { asyncHandler } from "../middlewares/asyncHandler.js";
import {
  validateBody,
  validateParams,
} from "../validators/validate.js";

/**
 * Mounted under /super-admin with SUPER_ADMIN role middleware.
 * Paths are relative to that mount.
 */
export const adminStudentProgressRouter = Router();

adminStudentProgressRouter.get(
  "/students/:studentId/enrollments/:enrollmentId/progress-control",
  validateParams(adminStudentEnrollmentProgressParamsSchema),
  asyncHandler(ctrl.getEnrollmentProgressControlHandler),
);

adminStudentProgressRouter.post(
  "/students/:studentId/enrollments/:enrollmentId/complete-remaining-lessons",
  validateParams(adminStudentEnrollmentProgressParamsSchema),
  validateBody(adminProgressReasonBodySchema),
  asyncHandler(ctrl.completeRemainingLessonsHandler),
);

adminStudentProgressRouter.post(
  "/students/:studentId/enrollments/:enrollmentId/lessons/:lessonId/complete",
  validateParams(adminStudentLessonProgressParamsSchema),
  validateBody(adminProgressReasonBodySchema),
  asyncHandler(ctrl.markLessonCompleteHandler),
);

adminStudentProgressRouter.post(
  "/students/:studentId/enrollments/:enrollmentId/lessons/:lessonId/revert-admin-completion",
  validateParams(adminStudentLessonProgressParamsSchema),
  validateBody(adminProgressReasonBodySchema),
  asyncHandler(ctrl.revertAdminLessonCompletionHandler),
);

adminStudentProgressRouter.post(
  "/students/:studentId/enrollments/:enrollmentId/final-assessment-access/grant",
  validateParams(adminStudentEnrollmentProgressParamsSchema),
  validateBody(adminProgressReasonBodySchema),
  asyncHandler(ctrl.grantFinalAccessOverrideHandler),
);

adminStudentProgressRouter.post(
  "/students/:studentId/enrollments/:enrollmentId/final-assessment-access/revoke",
  validateParams(adminStudentEnrollmentProgressParamsSchema),
  validateBody(adminProgressReasonBodySchema),
  asyncHandler(ctrl.revokeFinalAccessOverrideHandler),
);
