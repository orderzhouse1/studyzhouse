import type { Request, Response } from "express";

import { certificatePublicVerifyParamsSchema } from "@studyhouse/shared";

import * as certificateService from "../services/certificate.service.js";

export async function verifyCertificatePublicHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const { verificationCode } = certificatePublicVerifyParamsSchema.parse(
    req.params,
  );
  const data =
    await certificateService.verifyCertificatePublic(verificationCode);
  res.status(200).json({ success: true, data });
}
