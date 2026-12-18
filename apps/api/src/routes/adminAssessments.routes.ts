import { Router } from "express";

import * as adminAssessmentController from "../controllers/adminAssessment.controller.js";
import * as assessmentAssignmentFileController from "../controllers/assessmentAssignmentFile.controller.js";
import * as assessmentAssignmentPdfController from "../controllers/assessmentAssignmentPdf.controller.js";
import * as assessmentAiEvaluationController from "../controllers/assessmentAiEvaluation.controller.js";
import { asyncHandler } from "../middlewares/asyncHandler.js";
import {
  validateBody,
  validateParams,
  validateQuery,
} from "../validators/validate.js";
import {
  adminAssessmentAttemptIdParamsSchema,
  adminAssessmentAttemptsQuerySchema,
  adminAssessmentAuditorPromptPatchBodySchema,
  adminAssessmentChoiceCreateBodySchema,
  adminAssessmentChoiceIdParamsSchema,
  adminAssessmentChoicePatchBodySchema,
  adminAssessmentIdParamsSchema,
  adminAssessmentOverrideBodySchema,
  adminAssessmentPatchBodySchema,
  adminAssessmentAssignmentFileParamsSchema,
  adminAssessmentAssignmentFilePatchBodySchema,
  adminAssessmentAssignmentFilesReorderBodySchema,
  adminAssessmentAssignmentFilesUploadBodySchema,
  adminAssessmentPdfUploadBodySchema,
  adminAssessmentQuestionCreateBodySchema,
  adminAssessmentQuestionIdParamsSchema,
  adminAssessmentQuestionPatchBodySchema,
  adminAssessmentReorderBodySchema,
  adminAssessmentStatusBodySchema,
  adminCourseFinalUpsertBodySchema,
  adminCourseParamsSchema,
  adminLessonIdParamsSchema,
  adminLessonQuizUpsertBodySchema,
} from "@studyhouse/shared";

/**
 * Mounted at /api/v1/admin
 * Course-scoped assessment routes that live under /admin/courses are registered
 * via registerCourseAssessmentAdminRoutes on coursesAdminRouter.
 */
export const adminAssessmentsRouter = Router();

adminAssessmentsRouter.get(
  "/lessons/:lessonId/assessment",
  validateParams(adminLessonIdParamsSchema),
  asyncHandler(adminAssessmentController.getLessonAssessmentAdminHandler),
);

adminAssessmentsRouter.patch(
  "/lessons/:lessonId/assessment",
  validateParams(adminLessonIdParamsSchema),
  validateBody(adminLessonQuizUpsertBodySchema),
  asyncHandler(adminAssessmentController.patchLessonAssessmentAdminHandler),
);

/** Legacy alias kept for compatibility */
adminAssessmentsRouter.post(
  "/lessons/:lessonId/assessments/lesson-quiz",
  validateParams(adminLessonIdParamsSchema),
  validateBody(adminLessonQuizUpsertBodySchema),
  asyncHandler(adminAssessmentController.upsertLessonQuizAdminHandler),
);

adminAssessmentsRouter.get(
  "/assessments/:assessmentId",
  validateParams(adminAssessmentIdParamsSchema),
  asyncHandler(adminAssessmentController.getAssessmentAdminHandler),
);

adminAssessmentsRouter.patch(
  "/assessments/:assessmentId",
  validateParams(adminAssessmentIdParamsSchema),
  validateBody(adminAssessmentPatchBodySchema),
  asyncHandler(adminAssessmentController.patchAssessmentAdminHandler),
);

adminAssessmentsRouter.patch(
  "/assessments/:assessmentId/status",
  validateParams(adminAssessmentIdParamsSchema),
  validateBody(adminAssessmentStatusBodySchema),
  asyncHandler(adminAssessmentController.setAssessmentStatusAdminHandler),
);

adminAssessmentsRouter.get(
  "/assessments/:assessmentId/questions",
  validateParams(adminAssessmentIdParamsSchema),
  asyncHandler(adminAssessmentController.listAssessmentQuestionsAdminHandler),
);

adminAssessmentsRouter.post(
  "/assessments/:assessmentId/questions",
  validateParams(adminAssessmentIdParamsSchema),
  validateBody(adminAssessmentQuestionCreateBodySchema),
  asyncHandler(adminAssessmentController.createQuestionAdminHandler),
);

adminAssessmentsRouter.get(
  "/assessments/:assessmentId/attempts",
  validateParams(adminAssessmentIdParamsSchema),
  validateQuery(adminAssessmentAttemptsQuerySchema),
  asyncHandler(adminAssessmentController.listAssessmentAttemptsAdminHandler),
);

adminAssessmentsRouter.patch(
  "/assessments/:assessmentId/reorder",
  validateParams(adminAssessmentIdParamsSchema),
  validateBody(adminAssessmentReorderBodySchema),
  asyncHandler(adminAssessmentController.reorderAssessmentAdminHandler),
);

adminAssessmentsRouter.patch(
  "/assessment-questions/:questionId",
  validateParams(adminAssessmentQuestionIdParamsSchema),
  validateBody(adminAssessmentQuestionPatchBodySchema),
  asyncHandler(adminAssessmentController.patchQuestionAdminHandler),
);

adminAssessmentsRouter.delete(
  "/assessment-questions/:questionId",
  validateParams(adminAssessmentQuestionIdParamsSchema),
  asyncHandler(adminAssessmentController.deleteQuestionAdminHandler),
);

adminAssessmentsRouter.post(
  "/assessment-questions/:questionId/choices",
  validateParams(adminAssessmentQuestionIdParamsSchema),
  validateBody(adminAssessmentChoiceCreateBodySchema),
  asyncHandler(adminAssessmentController.createChoiceAdminHandler),
);

adminAssessmentsRouter.patch(
  "/assessment-choices/:choiceId",
  validateParams(adminAssessmentChoiceIdParamsSchema),
  validateBody(adminAssessmentChoicePatchBodySchema),
  asyncHandler(adminAssessmentController.patchChoiceAdminHandler),
);

adminAssessmentsRouter.delete(
  "/assessment-choices/:choiceId",
  validateParams(adminAssessmentChoiceIdParamsSchema),
  asyncHandler(adminAssessmentController.deleteChoiceAdminHandler),
);

adminAssessmentsRouter.get(
  "/assessment-attempts/:attemptId",
  validateParams(adminAssessmentAttemptIdParamsSchema),
  asyncHandler(adminAssessmentController.getAssessmentAttemptAdminHandler),
);

adminAssessmentsRouter.post(
  "/assessment-attempts/:attemptId/override",
  validateParams(adminAssessmentAttemptIdParamsSchema),
  validateBody(adminAssessmentOverrideBodySchema),
  asyncHandler(adminAssessmentController.overrideAssessmentAttemptAdminHandler),
);

adminAssessmentsRouter.get(
  "/assessments/:assessmentId/assignment-files",
  validateParams(adminAssessmentIdParamsSchema),
  asyncHandler(assessmentAssignmentFileController.listAdminAssignmentFilesHandler),
);

adminAssessmentsRouter.post(
  "/assessments/:assessmentId/assignment-files",
  validateParams(adminAssessmentIdParamsSchema),
  validateBody(adminAssessmentAssignmentFilesUploadBodySchema),
  asyncHandler(assessmentAssignmentFileController.uploadAdminAssignmentFilesHandler),
);

adminAssessmentsRouter.patch(
  "/assessments/:assessmentId/assignment-files/reorder",
  validateParams(adminAssessmentIdParamsSchema),
  validateBody(adminAssessmentAssignmentFilesReorderBodySchema),
  asyncHandler(
    assessmentAssignmentFileController.reorderAdminAssignmentFilesHandler,
  ),
);

adminAssessmentsRouter.get(
  "/assessments/:assessmentId/assignment-files/:fileId/download",
  validateParams(adminAssessmentAssignmentFileParamsSchema),
  asyncHandler(
    assessmentAssignmentFileController.downloadAdminAssignmentFileHandler,
  ),
);

adminAssessmentsRouter.patch(
  "/assessments/:assessmentId/assignment-files/:fileId",
  validateParams(adminAssessmentAssignmentFileParamsSchema),
  validateBody(adminAssessmentAssignmentFilePatchBodySchema),
  asyncHandler(assessmentAssignmentFileController.patchAdminAssignmentFileHandler),
);

adminAssessmentsRouter.delete(
  "/assessments/:assessmentId/assignment-files/:fileId",
  validateParams(adminAssessmentAssignmentFileParamsSchema),
  asyncHandler(assessmentAssignmentFileController.deleteAdminAssignmentFileHandler),
);

adminAssessmentsRouter.post(
  "/assessments/:assessmentId/assignment-pdf",
  validateParams(adminAssessmentIdParamsSchema),
  validateBody(adminAssessmentPdfUploadBodySchema),
  asyncHandler(
    assessmentAssignmentPdfController.uploadAssessmentAssignmentPdfAdminHandler,
  ),
);

adminAssessmentsRouter.get(
  "/assessments/:assessmentId/assignment-pdf/download",
  validateParams(adminAssessmentIdParamsSchema),
  asyncHandler(
    assessmentAssignmentPdfController.downloadAssessmentAssignmentPdfAdminHandler,
  ),
);

adminAssessmentsRouter.get(
  "/assessment-auditor-prompt",
  asyncHandler(
    assessmentAssignmentPdfController.getAssessmentAuditorPromptAdminHandler,
  ),
);

adminAssessmentsRouter.patch(
  "/assessment-auditor-prompt",
  validateBody(adminAssessmentAuditorPromptPatchBodySchema),
  asyncHandler(
    assessmentAssignmentPdfController.patchAssessmentAuditorPromptAdminHandler,
  ),
);

adminAssessmentsRouter.get(
  "/gemini-assessment-settings",
  asyncHandler(assessmentAiEvaluationController.getGeminiSettingsAdminHandler),
);

adminAssessmentsRouter.patch(
  "/gemini-assessment-settings",
  asyncHandler(assessmentAiEvaluationController.updateGeminiSettingsAdminHandler),
);

adminAssessmentsRouter.get(
  "/assessments/:assessmentId/ai-evaluations",
  validateParams(adminAssessmentIdParamsSchema),
  asyncHandler(assessmentAiEvaluationController.listAiEvaluationsAdminHandler),
);

adminAssessmentsRouter.patch(
  "/ai-evaluations/:evaluationId/override",
  asyncHandler(assessmentAiEvaluationController.overrideAiEvaluationAdminHandler),
);

/** Routes to attach on coursesAdminRouter (mounted at /admin/courses). */
export function registerCourseAssessmentAdminRoutes(router: Router): void {
  router.get(
    "/:courseId/assessments",
    validateParams(adminCourseParamsSchema),
    asyncHandler(adminAssessmentController.listCourseAssessmentsAdminHandler),
  );

  router.get(
    "/:courseId/final-assessment",
    validateParams(adminCourseParamsSchema),
    asyncHandler(adminAssessmentController.getCourseFinalAssessmentAdminHandler),
  );

  router.patch(
    "/:courseId/final-assessment",
    validateParams(adminCourseParamsSchema),
    validateBody(adminCourseFinalUpsertBodySchema),
    asyncHandler(
      adminAssessmentController.patchCourseFinalAssessmentAdminHandler,
    ),
  );

  /** Legacy alias */
  router.post(
    "/:courseId/assessments/course-final",
    validateParams(adminCourseParamsSchema),
    validateBody(adminCourseFinalUpsertBodySchema),
    asyncHandler(adminAssessmentController.upsertCourseFinalAdminHandler),
  );
}
