import { Router } from "express";
import {
  courseOwnerAgreementBodySchema,
  courseOwnerAssignBodySchema,
  courseOwnerAssignmentParamsSchema,
  courseOwnerCorrectBodySchema,
  courseOwnerListQuerySchema,
  courseOwnerPromoteBodySchema,
  courseOwnerReconcileBodySchema,
  courseOwnerRefundBodySchema,
  courseOwnerSettingsPatchSchema,
  courseOwnerSettlementBodySchema,
  courseOwnerStatusBodySchema,
  courseOwnerUserParamsSchema,
} from "@studyhouse/shared";

import * as controller from "../controllers/adminCourseOwner.controller.js";
import { asyncHandler } from "../middlewares/asyncHandler.js";
import { validateBody, validateParams, validateQuery } from "../validators/validate.js";

export const adminCourseOwnerRouter = Router();

adminCourseOwnerRouter.get(
  "/",
  validateQuery(courseOwnerListQuerySchema),
  asyncHandler(controller.listOwners),
);
adminCourseOwnerRouter.get("/settings", asyncHandler(controller.getSettings));
adminCourseOwnerRouter.patch(
  "/settings",
  validateBody(courseOwnerSettingsPatchSchema),
  asyncHandler(controller.patchSettings),
);
adminCourseOwnerRouter.get("/students", asyncHandler(controller.searchStudents));
adminCourseOwnerRouter.get("/courses", asyncHandler(controller.listCourses));
adminCourseOwnerRouter.get(
  "/:userId",
  validateParams(courseOwnerUserParamsSchema),
  asyncHandler(controller.ownerDetail),
);
adminCourseOwnerRouter.post(
  "/promote",
  validateBody(courseOwnerPromoteBodySchema),
  asyncHandler(controller.promote),
);
adminCourseOwnerRouter.post(
  "/:userId/suspend",
  validateParams(courseOwnerUserParamsSchema),
  validateBody(courseOwnerStatusBodySchema),
  asyncHandler(controller.suspend),
);
adminCourseOwnerRouter.post(
  "/:userId/revoke",
  validateParams(courseOwnerUserParamsSchema),
  validateBody(courseOwnerStatusBodySchema),
  asyncHandler(controller.revoke),
);
adminCourseOwnerRouter.post(
  "/:userId/reactivate",
  validateParams(courseOwnerUserParamsSchema),
  validateBody(courseOwnerStatusBodySchema),
  asyncHandler(controller.reactivate),
);
adminCourseOwnerRouter.post(
  "/:userId/assignments",
  validateParams(courseOwnerUserParamsSchema),
  validateBody(courseOwnerAssignBodySchema),
  asyncHandler(controller.assign),
);
adminCourseOwnerRouter.post(
  "/:userId/assignments/:courseId/unassign",
  validateParams(courseOwnerAssignmentParamsSchema),
  validateBody(courseOwnerStatusBodySchema),
  asyncHandler(controller.unassign),
);
adminCourseOwnerRouter.post(
  "/:userId/agreements",
  validateParams(courseOwnerUserParamsSchema),
  validateBody(courseOwnerAgreementBodySchema),
  asyncHandler(controller.agreement),
);
adminCourseOwnerRouter.get(
  "/:userId/unattributed",
  validateParams(courseOwnerUserParamsSchema),
  asyncHandler(controller.unattributed),
);
adminCourseOwnerRouter.post(
  "/:userId/reconcile",
  validateParams(courseOwnerUserParamsSchema),
  validateBody(courseOwnerReconcileBodySchema),
  asyncHandler(controller.reconcile),
);
adminCourseOwnerRouter.post(
  "/corrections",
  validateBody(courseOwnerCorrectBodySchema),
  asyncHandler(controller.correct),
);
adminCourseOwnerRouter.post(
  "/:userId/settlements",
  validateParams(courseOwnerUserParamsSchema),
  validateBody(courseOwnerSettlementBodySchema),
  asyncHandler(controller.settlement),
);
adminCourseOwnerRouter.post(
  "/refunds",
  validateBody(courseOwnerRefundBodySchema),
  asyncHandler(controller.refund),
);
