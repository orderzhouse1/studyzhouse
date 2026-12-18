import type { Request, Response } from "express";

import {
  certificateIdParamsSchema,
  studentCertificateCourseParamsSchema,
} from "@studyhouse/shared";

import { AppError } from "../lib/AppError.js";
import * as certificateService from "../services/certificate.service.js";

function requireStudentId(req: Request): string {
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

export async function listStudentCertificatesHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const studentId = requireStudentId(req);
  const data = await certificateService.getStudentCertificates(studentId);
  res.status(200).json({ success: true, data });
}

export async function getStudentCourseCertificateHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const studentId = requireStudentId(req);
  const { courseId } = studentCertificateCourseParamsSchema.parse(req.params);
  const data = await certificateService.getStudentCourseCertificate(
    studentId,
    courseId,
  );
  res.status(200).json({ success: true, data });
}

export async function issueStudentCourseCertificateHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const studentId = requireStudentId(req);
  const { courseId } = studentCertificateCourseParamsSchema.parse(req.params);
  const data = await certificateService.issueStudentCourseCertificate(
    studentId,
    courseId,
    req,
  );
  res.status(data.created ? 201 : 200).json({ success: true, data });
}

/** GET /student/certificates/:certificateId/download */
export async function downloadStudentCertificateHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const studentId = requireStudentId(req);
  const { certificateId } = certificateIdParamsSchema.parse(req.params);
  const bundle = await certificateService.buildStudentCertificatePdf(
    studentId,
    certificateId,
  );
  sendCertificatePdf(res, bundle);
}
