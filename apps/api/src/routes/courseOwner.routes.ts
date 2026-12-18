import { Router } from "express";
import {
  courseOwnerCaptureBodySchema,
  courseOwnerDashboardQuerySchema,
} from "@studyhouse/shared";

import * as controller from "../controllers/courseOwner.controller.js";
import { asyncHandler } from "../middlewares/asyncHandler.js";
import { optionalAuth } from "../middlewares/optionalAuth.js";
import { validateBody, validateQuery } from "../validators/validate.js";

export const courseOwnerPublicRouter = Router();

courseOwnerPublicRouter.post(
  "/attribution",
  optionalAuth,
  validateBody(courseOwnerCaptureBodySchema),
  asyncHandler(controller.captureAttribution),
);

export const courseOwnerRouter = Router();

courseOwnerRouter.get(
  "/dashboard",
  validateQuery(courseOwnerDashboardQuerySchema),
  asyncHandler(controller.ownerDashboard),
);

courseOwnerRouter.get("/status", asyncHandler(controller.ownerPortalStatus));
