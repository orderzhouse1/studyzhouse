import { Router } from "express";

import { certificatePublicVerifyParamsSchema } from "@studyhouse/shared";

import * as publicCertificateController from "../controllers/publicCertificate.controller.js";
import { asyncHandler } from "../middlewares/asyncHandler.js";
import { validateParams } from "../validators/validate.js";

/** Mounted at /api/v1/public/certificates */
export const publicCertificatesRouter = Router();

publicCertificatesRouter.get(
  "/verify/:verificationCode",
  validateParams(certificatePublicVerifyParamsSchema),
  asyncHandler(publicCertificateController.verifyCertificatePublicHandler),
);
