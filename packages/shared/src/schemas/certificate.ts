import { z } from "zod";

import { MAX_PAGE_SIZE } from "../constants";
import { paginationQuerySchema } from "./pagination";

export const certificateStatusSchema = z.enum(["ACTIVE", "REVOKED"]);

export type CertificateStatus = z.infer<typeof certificateStatusSchema>;

export const certificatePublicVerifyParamsSchema = z.object({
  verificationCode: z.string().trim().min(8).max(64),
});

export const certificateIdParamsSchema = z.object({
  certificateId: z.string().cuid(),
});

export const studentCertificateCourseParamsSchema = z.object({
  courseId: z.string().cuid(),
});

export const adminCertificatesQuerySchema = paginationQuerySchema
  .extend({
    studentId: z.string().cuid().optional(),
    courseId: z.string().cuid().optional(),
    status: certificateStatusSchema.optional(),
    dateFrom: z.coerce.date().optional(),
    dateTo: z.coerce.date().optional(),
    limit: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).optional(),
  })
  .transform((q) => ({
    page: q.page,
    pageSize: q.limit ?? q.pageSize,
    studentId: q.studentId,
    courseId: q.courseId,
    status: q.status,
    dateFrom: q.dateFrom,
    dateTo: q.dateTo,
  }));

export type AdminCertificatesQuery = z.infer<
  typeof adminCertificatesQuerySchema
>;

export const adminCertificateRevokeBodySchema = z.object({
  reason: z
    .string()
    .trim()
    .min(5, "سبب الإلغاء مطلوب ويجب أن يكون واضحاً.")
    .max(2000),
});

export type AdminCertificateRevokeBody = z.infer<
  typeof adminCertificateRevokeBodySchema
>;

/** Student-facing certificate summary (no private pdf paths as download URLs). */
export const studentCertificateItemSchema = z.object({
  id: z.string(),
  certificateNumber: z.string(),
  verificationCode: z.string(),
  courseId: z.string(),
  courseTitle: z.string(),
  courseSlug: z.string().nullable(),
  status: certificateStatusSchema,
  issuedAt: z.string(),
  revokedAt: z.string().nullable(),
  completionSource: z.string().nullable(),
  finalScore: z.number().int().nullable(),
  hasPdf: z.boolean(),
});

export type StudentCertificateItem = z.infer<
  typeof studentCertificateItemSchema
>;

export const studentCertificatesListResponseSchema = z.object({
  items: z.array(studentCertificateItemSchema),
});

export const studentCertificateIssueResponseSchema = z.object({
  created: z.boolean(),
  certificate: studentCertificateItemSchema,
});

export const adminCertificateItemSchema = studentCertificateItemSchema.extend({
  studentId: z.string(),
  studentName: z.string(),
  studentEmail: z.string().optional(),
  enrollmentId: z.string(),
  assessmentAttemptId: z.string().nullable(),
  revokedReason: z.string().nullable(),
});

export type AdminCertificateItem = z.infer<typeof adminCertificateItemSchema>;

export const adminCertificatesListResponseSchema = z.object({
  page: z.number().int(),
  pageSize: z.number().int(),
  total: z.number().int(),
  items: z.array(adminCertificateItemSchema),
});

export const adminCertificateRevokeResponseSchema = z.object({
  certificate: adminCertificateItemSchema,
});

/** Public verification — safe snapshot only. */
export const publicCertificateVerificationSchema = z.object({
  valid: z.boolean(),
  status: certificateStatusSchema.nullable(),
  studentName: z.string().nullable(),
  courseTitle: z.string().nullable(),
  issuedAt: z.string().nullable(),
  revokedAt: z.string().nullable(),
  certificateNumber: z.string().nullable(),
  message: z.string().optional(),
});

export type PublicCertificateVerification = z.infer<
  typeof publicCertificateVerificationSchema
>;
