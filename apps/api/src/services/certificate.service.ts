import { randomBytes } from "node:crypto";

import type { Request } from "express";
import {
  AssessmentScope,
  CertificateStatus,
  EnrollmentStatus,
  type Certificate,
  type Prisma,
} from "@prisma/client";

import type {
  AdminCertificateRevokeBody,
  AdminCertificatesQuery,
} from "@studyhouse/shared";

import { AppError } from "../lib/AppError.js";
import { prisma } from "../lib/prisma.js";
import { prismaSkipTake } from "../lib/pagination.js";
import { writeAuditLog } from "./audit.service.js";

/** Detect missing Certificate tables / columns when migration is not applied. */
export function isCertificateSchemaMissingError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const e = err as { code?: string; message?: string };
  if (e.code === "P2021" || e.code === "P2022") return true;
  const msg = e.message ?? "";
  return /does not exist|Certificate|relation .*certificate/i.test(msg);
}

export function throwIfCertificateSchemaNotReady(err: unknown): never {
  if (err instanceof AppError) throw err;
  if (isCertificateSchemaMissingError(err)) {
    throw new AppError(
      "CERTIFICATE_SCHEMA_NOT_READY",
      "نظام الشهادات غير جاهز على قاعدة البيانات بعد. لم تُطبَّق الهجرة.",
      503,
    );
  }
  throw err;
}

export async function withCertificateSchemaReady<T>(
  fn: () => Promise<T>,
): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    throwIfCertificateSchemaNotReady(err);
  }
}

export function generateCertificateNumber(now = new Date()): string {
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, "0");
  const d = String(now.getUTCDate()).padStart(2, "0");
  const suffix = randomBytes(3).toString("hex").toUpperCase();
  return `SH-${y}${m}${d}-${suffix}`;
}

export function generateVerificationCode(): string {
  return randomBytes(16).toString("hex");
}

function mapStudentCertificate(c: Certificate) {
  return {
    id: c.id,
    certificateNumber: c.certificateNumber,
    verificationCode: c.verificationCode,
    courseId: c.courseId,
    courseTitle: c.courseTitleSnapshot,
    courseSlug: c.courseSlugSnapshot,
    status: c.status,
    issuedAt: c.issuedAt.toISOString(),
    revokedAt: c.revokedAt?.toISOString() ?? null,
    completionSource: c.completionSource,
    finalScore: c.finalScore,
    hasPdf: Boolean(c.pdfPath),
  };
}

function mapAdminCertificate(
  c: Certificate & {
    student?: { id: string; fullName: string; email: string };
  },
) {
  return {
    ...mapStudentCertificate(c),
    studentId: c.studentId,
    studentName: c.studentNameSnapshot,
    studentEmail: c.student?.email,
    enrollmentId: c.enrollmentId,
    assessmentAttemptId: c.assessmentAttemptId,
    revokedReason: c.revokedReason,
  };
}

async function assertEnrollmentEligibleForCertificate(enrollmentId: string) {
  const enrollment = await prisma.enrollment.findUnique({
    where: { id: enrollmentId },
    include: {
      student: { select: { id: true, fullName: true, email: true } },
      course: {
        select: { id: true, title: true, slug: true, status: true },
      },
    },
  });
  if (!enrollment) {
    throw new AppError("NOT_FOUND", "التسجيل غير موجود.", 404);
  }
  if (enrollment.status !== EnrollmentStatus.COMPLETED) {
    throw new AppError(
      "ENROLLMENT_NOT_COMPLETED",
      "لا يمكن إصدار شهادة قبل إكمال الكورس.",
      400,
    );
  }

  const courseFinal = await prisma.assessment.findFirst({
    where: {
      courseId: enrollment.courseId,
      scope: AssessmentScope.COURSE_FINAL,
      isEnabled: true,
    },
    select: { id: true },
  });

  if (courseFinal) {
    const passedAttempt = await prisma.assessmentAttempt.findFirst({
      where: {
        assessmentId: courseFinal.id,
        studentId: enrollment.studentId,
        status: "PASSED",
      },
      orderBy: { gradedAt: "desc" },
    });
    const adminOverride =
      enrollment.completionSource === "ADMIN_OVERRIDE";
    if (!passedAttempt && !adminOverride) {
      throw new AppError(
        "FINAL_ASSESSMENT_NOT_PASSED",
        "يجب اجتياز الاختبار النهائي قبل إصدار الشهادة.",
        400,
      );
    }
  }

  return enrollment;
}

async function resolveFinalScoreAndAttempt(enrollment: {
  id: string;
  studentId: string;
  courseId: string;
  courseFinalAttemptId: string | null;
}) {
  if (enrollment.courseFinalAttemptId) {
    const attempt = await prisma.assessmentAttempt.findUnique({
      where: { id: enrollment.courseFinalAttemptId },
      select: { id: true, score: true, status: true },
    });
    if (attempt) {
      return {
        assessmentAttemptId: attempt.id,
        finalScore: attempt.score,
      };
    }
  }

  const courseFinal = await prisma.assessment.findFirst({
    where: {
      courseId: enrollment.courseId,
      scope: AssessmentScope.COURSE_FINAL,
    },
    select: { id: true },
  });
  if (!courseFinal) {
    return { assessmentAttemptId: null as string | null, finalScore: null as number | null };
  }

  const passed = await prisma.assessmentAttempt.findFirst({
    where: {
      assessmentId: courseFinal.id,
      studentId: enrollment.studentId,
      status: "PASSED",
    },
    orderBy: [{ score: "desc" }, { gradedAt: "desc" }],
    select: { id: true, score: true },
  });

  return {
    assessmentAttemptId: passed?.id ?? null,
    finalScore: passed?.score ?? null,
  };
}

export async function issueCertificateForEnrollment(
  enrollmentId: string,
  actorContext?: { actorId?: string | null; req?: Request },
) {
  return withCertificateSchemaReady(async () => {
    const existing = await prisma.certificate.findUnique({
      where: { enrollmentId },
    });
    if (existing && existing.status === CertificateStatus.ACTIVE) {
      return { created: false, certificate: mapStudentCertificate(existing) };
    }
    if (existing && existing.status === CertificateStatus.REVOKED) {
      throw new AppError(
        "CERTIFICATE_REVOKED",
        "توجد شهادة ملغاة لهذا التسجيل. راجع الإدارة لإعادة الإصدار.",
        409,
      );
    }

    const enrollment = await assertEnrollmentEligibleForCertificate(
      enrollmentId,
    );
    const scoreInfo = await resolveFinalScoreAndAttempt(enrollment);

    let created: Certificate | null = null;
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        created = await prisma.certificate.create({
          data: {
            certificateNumber: generateCertificateNumber(),
            verificationCode: generateVerificationCode(),
            studentId: enrollment.studentId,
            courseId: enrollment.courseId,
            enrollmentId: enrollment.id,
            status: CertificateStatus.ACTIVE,
            studentNameSnapshot: enrollment.student.fullName,
            courseTitleSnapshot: enrollment.course.title,
            courseSlugSnapshot: enrollment.course.slug,
            completionSource: enrollment.completionSource ?? null,
            finalScore: scoreInfo.finalScore,
            assessmentAttemptId: scoreInfo.assessmentAttemptId,
            pdfPath: null,
          },
        });
        break;
      } catch (err) {
        if (
          err &&
          typeof err === "object" &&
          "code" in err &&
          (err as { code?: string }).code === "P2002"
        ) {
          continue;
        }
        throw err;
      }
    }

    if (!created) {
      throw new AppError(
        "CERTIFICATE_ISSUE_FAILED",
        "تعذّر إنشاء الشهادة بعد عدة محاولات.",
        500,
      );
    }

    await writeAuditLog({
      actorId: actorContext?.actorId ?? enrollment.studentId,
      action: "CERTIFICATE_ISSUED",
      entityType: "Certificate",
      entityId: created.id,
      metadata: {
        enrollmentId,
        courseId: enrollment.courseId,
        studentId: enrollment.studentId,
        certificateNumber: created.certificateNumber,
      },
      afterJson: {
        id: created.id,
        status: created.status,
        certificateNumber: created.certificateNumber,
      },
      req: actorContext?.req,
    });

    return { created: true, certificate: mapStudentCertificate(created) };
  });
}

/**
 * Best-effort issuance after course completion.
 * Never throws CERTIFICATE_SCHEMA_NOT_READY to callers — swallows schema gaps.
 */
export async function ensureCertificateAfterCourseCompletion(
  enrollmentId: string,
  actorContext?: { actorId?: string | null; req?: Request },
): Promise<{ issued: boolean; skippedReason?: string }> {
  // Prisma client without Certificate delegate (unapplied migration / incomplete mocks)
  if (
    !prisma.certificate ||
    typeof prisma.certificate.findUnique !== "function"
  ) {
    return { issued: false, skippedReason: "CERTIFICATE_SCHEMA_NOT_READY" };
  }

  try {
    await issueCertificateForEnrollment(enrollmentId, actorContext);
    return { issued: true };
  } catch (err) {
    if (
      isCertificateSchemaMissingError(err) ||
      (err instanceof TypeError &&
        /certificate|findUnique|findFirst|create/i.test(String(err.message)))
    ) {
      return { issued: false, skippedReason: "CERTIFICATE_SCHEMA_NOT_READY" };
    }
    if (err instanceof AppError) {
      if (err.code === "CERTIFICATE_SCHEMA_NOT_READY") {
        return { issued: false, skippedReason: err.code };
      }
      console.warn(
        "[certificates] skipped issuance:",
        err.code,
        err.message,
      );
      return { issued: false, skippedReason: err.code };
    }
    console.warn("[certificates] unexpected issuance error", err);
    return { issued: false, skippedReason: "UNEXPECTED" };
  }
}

export async function revokeCertificate(
  certificateId: string,
  body: AdminCertificateRevokeBody,
  adminId: string,
  req?: Request,
) {
  return withCertificateSchemaReady(async () => {
    const reason = body.reason.trim();
    if (reason.length < 5) {
      throw new AppError(
        "VALIDATION_ERROR",
        "سبب الإلغاء مطلوب ويجب أن يكون واضحاً.",
        400,
      );
    }

    const existing = await prisma.certificate.findUnique({
      where: { id: certificateId },
      include: {
        student: { select: { id: true, fullName: true, email: true } },
      },
    });
    if (!existing) {
      throw new AppError("NOT_FOUND", "الشهادة غير موجودة.", 404);
    }
    if (existing.status === CertificateStatus.REVOKED) {
      return { certificate: mapAdminCertificate(existing) };
    }

    const now = new Date();
    const updated = await prisma.certificate.update({
      where: { id: certificateId },
      data: {
        status: CertificateStatus.REVOKED,
        revokedAt: now,
        revokedReason: reason,
      },
      include: {
        student: { select: { id: true, fullName: true, email: true } },
      },
    });

    await writeAuditLog({
      actorId: adminId,
      action: "CERTIFICATE_REVOKED",
      entityType: "Certificate",
      entityId: certificateId,
      severity: "WARNING",
      metadata: { reason },
      beforeJson: {
        status: existing.status,
        revokedAt: existing.revokedAt?.toISOString() ?? null,
      },
      afterJson: {
        status: updated.status,
        revokedAt: updated.revokedAt?.toISOString() ?? null,
        revokedReason: updated.revokedReason,
      },
      req,
    });

    return { certificate: mapAdminCertificate(updated) };
  });
}

export async function getStudentCertificates(studentId: string) {
  return withCertificateSchemaReady(async () => {
    const rows = await prisma.certificate.findMany({
      where: { studentId },
      orderBy: { issuedAt: "desc" },
    });
    return { items: rows.map(mapStudentCertificate) };
  });
}

export async function getStudentCourseCertificate(
  studentId: string,
  courseId: string,
) {
  return withCertificateSchemaReady(async () => {
    const enrollment = await prisma.enrollment.findUnique({
      where: {
        studentId_courseId: { studentId, courseId },
      },
    });
    if (!enrollment) {
      throw new AppError("NOT_FOUND", "لست مسجلاً في هذا الكورس.", 404);
    }

    let cert = await prisma.certificate.findUnique({
      where: { enrollmentId: enrollment.id },
    });

    if (!cert && enrollment.status === EnrollmentStatus.COMPLETED) {
      const issued = await issueCertificateForEnrollment(enrollment.id, {
        actorId: studentId,
      });
      return { created: issued.created, certificate: issued.certificate };
    }

    if (!cert) {
      throw new AppError(
        "CERTIFICATE_NOT_FOUND",
        "لا توجد شهادة لهذا الكورس بعد.",
        404,
      );
    }

    return { created: false, certificate: mapStudentCertificate(cert) };
  });
}

export async function issueStudentCourseCertificate(
  studentId: string,
  courseId: string,
  req?: Request,
) {
  return withCertificateSchemaReady(async () => {
    const enrollment = await prisma.enrollment.findUnique({
      where: {
        studentId_courseId: { studentId, courseId },
      },
    });
    if (!enrollment) {
      throw new AppError("NOT_FOUND", "لست مسجلاً في هذا الكورس.", 404);
    }
    return issueCertificateForEnrollment(enrollment.id, {
      actorId: studentId,
      req,
    });
  });
}

export async function listCertificatesAdmin(query: AdminCertificatesQuery) {
  return withCertificateSchemaReady(async () => {
    const { skip, take } = prismaSkipTake(query.page, query.pageSize);
    const where: Prisma.CertificateWhereInput = {
      ...(query.studentId ? { studentId: query.studentId } : {}),
      ...(query.courseId ? { courseId: query.courseId } : {}),
      ...(query.status ? { status: query.status as CertificateStatus } : {}),
      ...(query.dateFrom || query.dateTo
        ? {
            issuedAt: {
              ...(query.dateFrom ? { gte: query.dateFrom } : {}),
              ...(query.dateTo ? { lte: query.dateTo } : {}),
            },
          }
        : {}),
    };

    const [total, rows] = await Promise.all([
      prisma.certificate.count({ where }),
      prisma.certificate.findMany({
        where,
        orderBy: { issuedAt: "desc" },
        skip,
        take,
        include: {
          student: { select: { id: true, fullName: true, email: true } },
        },
      }),
    ]);

    return {
      page: query.page,
      pageSize: query.pageSize,
      total,
      items: rows.map(mapAdminCertificate),
    };
  });
}

export async function getCertificateAdmin(certificateId: string) {
  return withCertificateSchemaReady(async () => {
    const row = await prisma.certificate.findUnique({
      where: { id: certificateId },
      include: {
        student: { select: { id: true, fullName: true, email: true } },
      },
    });
    if (!row) {
      throw new AppError("NOT_FOUND", "الشهادة غير موجودة.", 404);
    }
    return { certificate: mapAdminCertificate(row) };
  });
}

export async function verifyCertificatePublic(verificationCode: string) {
  return withCertificateSchemaReady(async () => {
    const code = verificationCode.trim();
    const row = await prisma.certificate.findUnique({
      where: { verificationCode: code },
    });

    if (!row) {
      return {
        valid: false,
        status: null,
        studentName: null,
        courseTitle: null,
        issuedAt: null,
        revokedAt: null,
        certificateNumber: null,
        message: "رمز التحقق غير صالح.",
      };
    }

    const active = row.status === CertificateStatus.ACTIVE;
    return {
      valid: active,
      status: row.status,
      studentName: row.studentNameSnapshot,
      courseTitle: row.courseTitleSnapshot,
      issuedAt: row.issuedAt.toISOString(),
      revokedAt: row.revokedAt?.toISOString() ?? null,
      certificateNumber: row.certificateNumber,
      message: active
        ? "الشهادة سارية."
        : "هذه الشهادة ملغاة.",
    };
  });
}

export type CertificatePdfBundle = {
  buffer: Buffer;
  fileName: string;
  certificateNumber: string;
};

function buildVerificationUrl(verificationCode: string): string {
  return `/certificates/verify/${encodeURIComponent(verificationCode)}`;
}

async function loadCertificateRowForPdf(certificateId: string) {
  return withCertificateSchemaReady(async () => {
    const row = await prisma.certificate.findUnique({
      where: { id: certificateId },
    });
    if (!row) {
      throw new AppError("NOT_FOUND", "الشهادة غير موجودة.", 404);
    }
    return row;
  });
}

export async function buildStudentCertificatePdf(
  studentId: string,
  certificateId: string,
): Promise<CertificatePdfBundle> {
  const row = await loadCertificateRowForPdf(certificateId);
  if (row.studentId !== studentId) {
    throw new AppError("FORBIDDEN", "لا يمكنك تحميل هذه الشهادة.", 403);
  }
  if (row.status === CertificateStatus.REVOKED) {
    throw new AppError(
      "CERTIFICATE_REVOKED",
      "لا يمكن تحميل شهادة ملغاة.",
      403,
    );
  }
  if (row.status !== CertificateStatus.ACTIVE) {
    throw new AppError(
      "CERTIFICATE_NOT_DOWNLOADABLE",
      "لا يمكن تحميل هذه الشهادة حالياً.",
      403,
    );
  }

  const { generateCertificatePdfBuffer, certificatePdfFileName } =
    await import("./certificatePdf.service.js");

  const buffer = await generateCertificatePdfBuffer({
    certificateNumber: row.certificateNumber,
    verificationCode: row.verificationCode,
    studentNameSnapshot: row.studentNameSnapshot,
    courseTitleSnapshot: row.courseTitleSnapshot,
    status: row.status,
    issuedAt: row.issuedAt,
    revokedAt: row.revokedAt,
    revokedReason: null,
    finalScore: row.finalScore,
    completionSource: row.completionSource,
    verificationUrl: buildVerificationUrl(row.verificationCode),
    audience: "student",
  });

  return {
    buffer,
    fileName: certificatePdfFileName(row.certificateNumber),
    certificateNumber: row.certificateNumber,
  };
}

export async function buildAdminCertificatePdf(
  certificateId: string,
): Promise<CertificatePdfBundle> {
  const row = await loadCertificateRowForPdf(certificateId);

  const { generateCertificatePdfBuffer, certificatePdfFileName } =
    await import("./certificatePdf.service.js");

  const buffer = await generateCertificatePdfBuffer({
    certificateNumber: row.certificateNumber,
    verificationCode: row.verificationCode,
    studentNameSnapshot: row.studentNameSnapshot,
    courseTitleSnapshot: row.courseTitleSnapshot,
    status: row.status,
    issuedAt: row.issuedAt,
    revokedAt: row.revokedAt,
    revokedReason: row.revokedReason,
    finalScore: row.finalScore,
    completionSource: row.completionSource,
    verificationUrl: buildVerificationUrl(row.verificationCode),
    audience: "admin",
  });

  return {
    buffer,
    fileName: certificatePdfFileName(row.certificateNumber),
    certificateNumber: row.certificateNumber,
  };
}

