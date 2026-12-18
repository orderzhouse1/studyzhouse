import type { Request, Response } from "express";

import {
  adminCertificateRevokeBodySchema,
  adminCertificatesQuerySchema,
  certificateIdParamsSchema,
} from "@studyhouse/shared";

import { AppError } from "../lib/AppError.js";
import * as certificateService from "../services/certificate.service.js";

function requireAdminId(req: Request): string {
  const auth = req.auth;
  if (!auth) {
    throw new AppError("UNAUTHORIZED", "يجب تسجيل الدخول.", 401);
  }
  return auth.userId;
}

function sendCertificatePdf(
  res: Response,
  bundle: certificateService.CertificatePdfBundle,
): void {
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader(
    "Content-Disposition",
    `attachment; filename="${bundle.fileName}"; filename*=UTF-8''${encodeURIComponent(bundle.fileName)}`,
  );
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.status(200).send(bundle.buffer);
}

export async function listAdminCertificatesHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const query = adminCertificatesQuerySchema.parse(
    (req as Request & { validatedQuery?: unknown }).validatedQuery ??
      req.query,
  );
  const data = await certificateService.listCertificatesAdmin(query);
  res.status(200).json({ success: true, data });
}

export async function getAdminCertificateHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const { certificateId } = certificateIdParamsSchema.parse(req.params);
  const data = await certificateService.getCertificateAdmin(certificateId);
  res.status(200).json({ success: true, data });
}

export async function revokeAdminCertificateHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const adminId = requireAdminId(req);
  const { certificateId } = certificateIdParamsSchema.parse(req.params);
  const body = adminCertificateRevokeBodySchema.parse(req.body);
  const data = await certificateService.revokeCertificate(
    certificateId,
    body,
    adminId,
    req,
  );
  res.status(200).json({ success: true, data });
}

/** GET /admin/certificates/:certificateId/download */
export async function downloadAdminCertificateHandler(
  req: Request,
  res: Response,
): Promise<void> {
  requireAdminId(req);
  const { certificateId } = certificateIdParamsSchema.parse(req.params);
  const bundle =
    await certificateService.buildAdminCertificatePdf(certificateId);
  sendCertificatePdf(res, bundle);
}
