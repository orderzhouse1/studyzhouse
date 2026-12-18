import { Router } from "express";

import * as superAdminController from "../controllers/superAdmin.controller.js";
import { getAdminAuditLog } from "../controllers/adminAuditLog.controller.js";
import { asyncHandler } from "../middlewares/asyncHandler.js";
import {
  validateBody,
  validateParams,
  validateQuery,
} from "../validators/validate.js";
import {
  auditLogIdParamsSchema,
  emptyBodySchema,
  assessmentSubmissionFileKindParamsSchema,
  assessmentSubmissionIdParamsSchema,
  superAdminAdminCreateBodySchema,
  superAdminAdminIdParamsSchema,
  superAdminAdminPatchBodySchema,
  superAdminAdminsQuerySchema,
  superAdminAssessmentSubmissionReviewBodySchema,
  superAdminAssessmentSubmissionStudentParamsSchema,
  superAdminAssessmentSubmissionsStudentsQuerySchema,
  superAdminAuditLogsQuerySchema,
  superAdminSettingsPatchBodySchema,
} from "@studyhouse/shared";
import * as superAdminSubmissionController from "../controllers/superAdminAssessmentSubmission.controller.js";

export const superAdminRouter = Router();

superAdminRouter.get(
  "/overview",
  asyncHandler(superAdminController.getSuperAdminOverview),
);

superAdminRouter.get(
  "/admins",
  validateQuery(superAdminAdminsQuerySchema),
  asyncHandler(superAdminController.listSuperAdminAdmins),
);

superAdminRouter.post(
  "/admins",
  validateBody(superAdminAdminCreateBodySchema),
  asyncHandler(superAdminController.createSuperAdminAdmin),
);

superAdminRouter.post(
  "/admins/:adminId/disable",
  validateParams(superAdminAdminIdParamsSchema),
  validateBody(emptyBodySchema),
  asyncHandler(superAdminController.disableSuperAdminAdmin),
);

superAdminRouter.post(
  "/admins/:adminId/enable",
  validateParams(superAdminAdminIdParamsSchema),
  validateBody(emptyBodySchema),
  asyncHandler(superAdminController.enableSuperAdminAdmin),
);

superAdminRouter.get(
  "/admins/:adminId",
  validateParams(superAdminAdminIdParamsSchema),
  asyncHandler(superAdminController.getSuperAdminAdmin),
);

superAdminRouter.patch(
  "/admins/:adminId",
  validateParams(superAdminAdminIdParamsSchema),
  validateBody(superAdminAdminPatchBodySchema),
  asyncHandler(superAdminController.patchSuperAdminAdmin),
);

superAdminRouter.get(
  "/audit-logs",
  validateQuery(superAdminAuditLogsQuerySchema),
  asyncHandler(superAdminController.listSuperAdminAuditLogs),
);

superAdminRouter.get(
  "/audit-logs/:auditLogId",
  validateParams(auditLogIdParamsSchema),
  asyncHandler(getAdminAuditLog),
);

superAdminRouter.get(
  "/settings",
  asyncHandler(superAdminController.getSuperAdminSettings),
);

superAdminRouter.patch(
  "/settings",
  validateBody(superAdminSettingsPatchBodySchema),
  asyncHandler(superAdminController.patchSuperAdminSettings),
);

superAdminRouter.get(
  "/assessment-submissions/students",
  validateQuery(superAdminAssessmentSubmissionsStudentsQuerySchema),
  asyncHandler(superAdminSubmissionController.listStudentsWithSubmissionsHandler),
);

superAdminRouter.get(
  "/assessment-submissions/students/:userId",
  validateParams(superAdminAssessmentSubmissionStudentParamsSchema),
  asyncHandler(superAdminSubmissionController.getStudentSubmissionsGroupedHandler),
);

superAdminRouter.patch(
  "/assessment-submissions/:submissionId/review",
  validateParams(assessmentSubmissionIdParamsSchema),
  validateBody(superAdminAssessmentSubmissionReviewBodySchema),
  asyncHandler(superAdminSubmissionController.reviewAssessmentSubmissionHandler),
);

superAdminRouter.get(
  "/assessment-submissions/:submissionId/files/:kind",
  validateParams(assessmentSubmissionFileKindParamsSchema),
  asyncHandler(superAdminSubmissionController.downloadAdminSubmissionFileHandler),
);
