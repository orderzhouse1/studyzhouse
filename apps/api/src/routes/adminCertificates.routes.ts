import { Router } from "express";

import {
  adminCertificateRevokeBodySchema,
  adminCertificatesQuerySchema,
  certificateIdParamsSchema,
} from "@studyhouse/shared";

import * as adminCertificateController from "../controllers/adminCertificate.controller.js";
import { asyncHandler } from "../middlewares/asyncHandler.js";
import {
  validateBody,
  validateParams,
  validateQuery,
} from "../validators/validate.js";

/** Mounted at /api/v1/admin/certificates */
export const adminCertificatesRouter = Router();

adminCertificatesRouter.get(
  "/",
  validateQuery(adminCertificatesQuerySchema),
  asyncHandler(adminCertificateController.listAdminCertificatesHandler),
);

adminCertificatesRouter.get(
  "/:certificateId",
  validateParams(certificateIdParamsSchema),
  asyncHandler(adminCertificateController.getAdminCertificateHandler),
);

adminCertificatesRouter.get(
  "/:certificateId/download",
  validateParams(certificateIdParamsSchema),
  asyncHandler(adminCertificateController.downloadAdminCertificateHandler),
);

adminCertificatesRouter.post(
  "/:certificateId/revoke",
  validateParams(certificateIdParamsSchema),
  validateBody(adminCertificateRevokeBodySchema),
  asyncHandler(adminCertificateController.revokeAdminCertificateHandler),
);
