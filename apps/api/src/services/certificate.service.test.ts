import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  CertificateStatus,
  EnrollmentStatus,
} from "@prisma/client";

vi.mock("../lib/prisma.js", () => {
  const prisma = {
    enrollment: {
      findUnique: vi.fn(),
    },
    assessment: {
      findFirst: vi.fn(),
    },
    assessmentAttempt: {
      findFirst: vi.fn(),
      findUnique: vi.fn(),
    },
    certificate: {
      findUnique: vi.fn(),
      findMany: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      count: vi.fn(),
    },
    auditLog: {
      create: vi.fn(),
    },
  };
  return { prisma };
});

vi.mock("./audit.service.js", () => ({
  writeAuditLog: vi.fn().mockResolvedValue(undefined),
}));

import { prisma } from "../lib/prisma.js";
import { writeAuditLog } from "./audit.service.js";
import { AppError } from "../lib/AppError.js";

const prismaMock = prisma as unknown as {
  enrollment: { findUnique: ReturnType<typeof vi.fn> };
  assessment: { findFirst: ReturnType<typeof vi.fn> };
  assessmentAttempt: {
    findFirst: ReturnType<typeof vi.fn>;
    findUnique: ReturnType<typeof vi.fn>;
  };
  certificate: {
    findUnique: ReturnType<typeof vi.fn>;
    findMany: ReturnType<typeof vi.fn>;
    create: ReturnType<typeof vi.fn>;
    update: ReturnType<typeof vi.fn>;
    count: ReturnType<typeof vi.fn>;
  };
};

function completedEnrollment(overrides: Record<string, unknown> = {}) {
  return {
    id: "enr-1",
    studentId: "stu-1",
    courseId: "crs-1",
    status: EnrollmentStatus.COMPLETED,
    completionSource: "COURSE_FINAL_PASS",
    courseFinalAttemptId: "att-1",
    student: { id: "stu-1", fullName: "طالب تجريبي", email: "s@example.com" },
    course: {
      id: "crs-1",
      title: "كورس الكتابة",
      slug: "mswdh-kwrs-18",
      status: "PUBLISHED",
    },
    ...overrides,
  };
}

function activeCertificate(overrides: Record<string, unknown> = {}) {
  return {
    id: "cert-1",
    certificateNumber: "SH-20260916-ABCDEF",
    verificationCode: "abc123def456abc123def456abc123de",
    studentId: "stu-1",
    courseId: "crs-1",
    enrollmentId: "enr-1",
    issuedAt: new Date("2026-09-16T10:00:00.000Z"),
    revokedAt: null,
    revokedReason: null,
    status: CertificateStatus.ACTIVE,
    studentNameSnapshot: "طالب تجريبي",
    courseTitleSnapshot: "كورس الكتابة",
    courseSlugSnapshot: "mswdh-kwrs-18",
    completionSource: "COURSE_FINAL_PASS",
    finalScore: 90,
    assessmentAttemptId: "att-1",
    pdfPath: null,
    metadata: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.resetModules();
});

describe("certificate number / verification code", () => {
  it("generates unique-format safe certificate numbers", async () => {
    const { generateCertificateNumber } = await import(
      "./certificate.service.js"
    );
    const a = generateCertificateNumber(new Date("2026-09-16T00:00:00Z"));
    const b = generateCertificateNumber(new Date("2026-09-16T00:00:00Z"));
    expect(a).toMatch(/^SH-20260916-[0-9A-F]{6}$/);
    expect(b).toMatch(/^SH-20260916-[0-9A-F]{6}$/);
    expect(a).not.toBe(b);
  });

  it("generates unique-format safe verification codes", async () => {
    const { generateVerificationCode } = await import(
      "./certificate.service.js"
    );
    const a = generateVerificationCode();
    const b = generateVerificationCode();
    expect(a).toMatch(/^[0-9a-f]{32}$/);
    expect(b).toMatch(/^[0-9a-f]{32}$/);
    expect(a).not.toBe(b);
  });
});

describe("issueCertificateForEnrollment", () => {
  it("issues certificate for completed enrollment", async () => {
    const { issueCertificateForEnrollment } = await import(
      "./certificate.service.js"
    );
    prismaMock.certificate.findUnique.mockResolvedValue(null);
    prismaMock.enrollment.findUnique.mockResolvedValue(completedEnrollment());
    prismaMock.assessment.findFirst.mockResolvedValue(null);
    prismaMock.assessmentAttempt.findUnique.mockResolvedValue({
      id: "att-1",
      score: 90,
      status: "PASSED",
    });
    const created = activeCertificate();
    prismaMock.certificate.create.mockResolvedValue(created);

    const result = await issueCertificateForEnrollment("enr-1", {
      actorId: "stu-1",
    });
    expect(result.created).toBe(true);
    expect(result.certificate.certificateNumber).toBe(created.certificateNumber);
    expect(result.certificate.hasPdf).toBe(false);
    expect(writeAuditLog).toHaveBeenCalled();
  });

  it("rejects incomplete enrollment", async () => {
    const { issueCertificateForEnrollment } = await import(
      "./certificate.service.js"
    );
    prismaMock.certificate.findUnique.mockResolvedValue(null);
    prismaMock.enrollment.findUnique.mockResolvedValue(
      completedEnrollment({ status: EnrollmentStatus.ACTIVE }),
    );

    await expect(issueCertificateForEnrollment("enr-1")).rejects.toMatchObject({
      code: "ENROLLMENT_NOT_COMPLETED",
    });
  });

  it("rejects when enabled course final is not passed and not admin override", async () => {
    const { issueCertificateForEnrollment } = await import(
      "./certificate.service.js"
    );
    prismaMock.certificate.findUnique.mockResolvedValue(null);
    prismaMock.enrollment.findUnique.mockResolvedValue(
      completedEnrollment({
        completionSource: "LESSONS_ONLY",
        courseFinalAttemptId: null,
      }),
    );
    prismaMock.assessment.findFirst.mockResolvedValue({ id: "final-1" });
    prismaMock.assessmentAttempt.findFirst.mockResolvedValue(null);

    await expect(issueCertificateForEnrollment("enr-1")).rejects.toMatchObject({
      code: "FINAL_ASSESSMENT_NOT_PASSED",
    });
  });

  it("returns existing ACTIVE certificate idempotently", async () => {
    const { issueCertificateForEnrollment } = await import(
      "./certificate.service.js"
    );
    const existing = activeCertificate();
    prismaMock.certificate.findUnique.mockResolvedValue(existing);

    const result = await issueCertificateForEnrollment("enr-1");
    expect(result.created).toBe(false);
    expect(result.certificate.id).toBe("cert-1");
    expect(prismaMock.certificate.create).not.toHaveBeenCalled();
  });
});

describe("student ownership and public verification", () => {
  it("lists only certificates for the student", async () => {
    const { getStudentCertificates } = await import("./certificate.service.js");
    prismaMock.certificate.findMany.mockResolvedValue([activeCertificate()]);
    const data = await getStudentCertificates("stu-1");
    expect(prismaMock.certificate.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { studentId: "stu-1" } }),
    );
    expect(data.items).toHaveLength(1);
    expect(data.items[0]?.courseTitle).toBe("كورس الكتابة");
  });

  it("public verification returns safe snapshot only", async () => {
    const { verifyCertificatePublic } = await import(
      "./certificate.service.js"
    );
    prismaMock.certificate.findUnique.mockResolvedValue(activeCertificate());
    const data = await verifyCertificatePublic(
      "abc123def456abc123def456abc123de",
    );
    expect(data.valid).toBe(true);
    expect(data.studentName).toBe("طالب تجريبي");
    expect(data.courseTitle).toBe("كورس الكتابة");
    expect(data.certificateNumber).toBe("SH-20260916-ABCDEF");
    expect(JSON.stringify(data)).not.toContain("s@example.com");
    expect(JSON.stringify(data)).not.toContain("stu-1");
    expect(JSON.stringify(data)).not.toContain("enr-1");
    expect((data as { pdfPath?: string }).pdfPath).toBeUndefined();
  });

  it("public verification invalid code", async () => {
    const { verifyCertificatePublic } = await import(
      "./certificate.service.js"
    );
    prismaMock.certificate.findUnique.mockResolvedValue(null);
    const data = await verifyCertificatePublic("missingcodeXXXXXXXXXXXXXXXX");
    expect(data.valid).toBe(false);
    expect(data.message).toBeTruthy();
  });
});

describe("admin list and revoke", () => {
  it("lists certificates with filters", async () => {
    const { listCertificatesAdmin } = await import("./certificate.service.js");
    prismaMock.certificate.count.mockResolvedValue(1);
    prismaMock.certificate.findMany.mockResolvedValue([
      {
        ...activeCertificate(),
        student: {
          id: "stu-1",
          fullName: "طالب تجريبي",
          email: "s@example.com",
        },
      },
    ]);
    const data = await listCertificatesAdmin({
      page: 1,
      pageSize: 20,
      studentId: "stu-1",
      courseId: undefined,
      status: "ACTIVE",
      dateFrom: undefined,
      dateTo: undefined,
    });
    expect(data.total).toBe(1);
    expect(data.items[0]?.studentEmail).toBe("s@example.com");
    expect(prismaMock.certificate.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          studentId: "stu-1",
          status: "ACTIVE",
        }),
      }),
    );
  });

  it("revoke requires meaningful reason (zod)", async () => {
    const { adminCertificateRevokeBodySchema } = await import(
      "@studyhouse/shared"
    );
    expect(() =>
      adminCertificateRevokeBodySchema.parse({ reason: "x" }),
    ).toThrow();
  });

  it("admin revoke sets status REVOKED", async () => {
    const { revokeCertificate } = await import("./certificate.service.js");
    prismaMock.certificate.findUnique.mockResolvedValue({
      ...activeCertificate(),
      student: {
        id: "stu-1",
        fullName: "طالب تجريبي",
        email: "s@example.com",
      },
    });
    prismaMock.certificate.update.mockResolvedValue({
      ...activeCertificate({
        status: CertificateStatus.REVOKED,
        revokedAt: new Date(),
        revokedReason: "سبب إداري واضح للإلغاء",
      }),
      student: {
        id: "stu-1",
        fullName: "طالب تجريبي",
        email: "s@example.com",
      },
    });

    const result = await revokeCertificate(
      "cert-1",
      { reason: "سبب إداري واضح للإلغاء" },
      "admin-1",
    );
    expect(result.certificate.status).toBe("REVOKED");
    expect(writeAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({ action: "CERTIFICATE_REVOKED" }),
    );
  });
});

describe("schema-not-ready and completion integration safety", () => {
  it("missing schema returns CERTIFICATE_SCHEMA_NOT_READY", async () => {
    const { getStudentCertificates } = await import("./certificate.service.js");
    prismaMock.certificate.findMany.mockRejectedValue({
      code: "P2021",
      message: 'relation "Certificate" does not exist',
    });
    await expect(getStudentCertificates("stu-1")).rejects.toMatchObject({
      code: "CERTIFICATE_SCHEMA_NOT_READY",
      statusCode: 503,
    });
  });

  it("ensureCertificateAfterCourseCompletion does not throw on missing schema", async () => {
    const { ensureCertificateAfterCourseCompletion } = await import(
      "./certificate.service.js"
    );
    prismaMock.certificate.findUnique.mockRejectedValue({
      code: "P2021",
      message: 'relation "Certificate" does not exist',
    });
    const result = await ensureCertificateAfterCourseCompletion("enr-1");
    expect(result.issued).toBe(false);
    expect(result.skippedReason).toBe("CERTIFICATE_SCHEMA_NOT_READY");
  });

  it("maps schema missing helper", async () => {
    const { isCertificateSchemaMissingError } = await import(
      "./certificate.service.js"
    );
    expect(
      isCertificateSchemaMissingError({
        code: "P2021",
        message: "Certificate",
      }),
    ).toBe(true);
    expect(isCertificateSchemaMissingError(new Error("other"))).toBe(false);
  });
});

describe("certificate PDF download authorization", () => {
  it("student can download own ACTIVE certificate PDF", async () => {
    prismaMock.certificate.findUnique.mockResolvedValue(activeCertificate());
    const { buildStudentCertificatePdf } = await import(
      "./certificate.service.js"
    );
    const bundle = await buildStudentCertificatePdf("stu-1", "cert-1");
    expect(bundle.buffer.subarray(0, 5).toString("utf8")).toBe("%PDF-");
    expect(bundle.fileName).toContain("SH-20260916-ABCDEF");
    expect(bundle.fileName.endsWith(".pdf")).toBe(true);
  });

  it("student cannot download another student's certificate", async () => {
    prismaMock.certificate.findUnique.mockResolvedValue(activeCertificate());
    const { buildStudentCertificatePdf } = await import(
      "./certificate.service.js"
    );
    await expect(
      buildStudentCertificatePdf("other-stu", "cert-1"),
    ).rejects.toMatchObject({ code: "FORBIDDEN", statusCode: 403 });
  });

  it("student cannot download REVOKED certificate", async () => {
    prismaMock.certificate.findUnique.mockResolvedValue(
      activeCertificate({
        status: CertificateStatus.REVOKED,
        revokedAt: new Date(),
        revokedReason: "سبب واضح للإلغاء هنا",
      }),
    );
    const { buildStudentCertificatePdf } = await import(
      "./certificate.service.js"
    );
    await expect(
      buildStudentCertificatePdf("stu-1", "cert-1"),
    ).rejects.toMatchObject({ code: "CERTIFICATE_REVOKED", statusCode: 403 });
  });

  it("admin can download ACTIVE or REVOKED certificate PDF", async () => {
    prismaMock.certificate.findUnique.mockResolvedValue(activeCertificate());
    const { buildAdminCertificatePdf } = await import(
      "./certificate.service.js"
    );
    const active = await buildAdminCertificatePdf("cert-1");
    expect(active.buffer.subarray(0, 5).toString("utf8")).toBe("%PDF-");

    prismaMock.certificate.findUnique.mockResolvedValue(
      activeCertificate({
        status: CertificateStatus.REVOKED,
        revokedAt: new Date(),
        revokedReason: "سبب إداري واضح للإلغاء",
      }),
    );
    const revoked = await buildAdminCertificatePdf("cert-1");
    expect(revoked.buffer.subarray(0, 5).toString("utf8")).toBe("%PDF-");
  });

  it("schema-not-ready on download returns CERTIFICATE_SCHEMA_NOT_READY", async () => {
    prismaMock.certificate.findUnique.mockRejectedValue({
      code: "P2021",
      message: 'relation "Certificate" does not exist',
    });
    const { buildStudentCertificatePdf } = await import(
      "./certificate.service.js"
    );
    await expect(
      buildStudentCertificatePdf("stu-1", "cert-1"),
    ).rejects.toMatchObject({ code: "CERTIFICATE_SCHEMA_NOT_READY" });
  });
});

describe("certificate routes registered", () => {
  it("registers student, admin, and public certificate paths", async () => {
    const { studentRouter } = await import("../routes/student.routes.js");
    const { adminCertificatesRouter } = await import(
      "../routes/adminCertificates.routes.js"
    );
    const { publicCertificatesRouter } = await import(
      "../routes/publicCertificates.routes.js"
    );

    function stackPaths(router: {
      stack?: Array<{ route?: { path?: string } }>;
    }) {
      return (router.stack ?? [])
        .map((l) => l.route?.path)
        .filter(Boolean) as string[];
    }

    expect(stackPaths(studentRouter as never)).toEqual(
      expect.arrayContaining([
        "/certificates",
        "/certificates/:certificateId/download",
        "/courses/:courseId/certificate",
        "/courses/:courseId/certificate/issue",
      ]),
    );
    expect(stackPaths(adminCertificatesRouter as never)).toEqual(
      expect.arrayContaining([
        "/",
        "/:certificateId",
        "/:certificateId/download",
        "/:certificateId/revoke",
      ]),
    );
    expect(stackPaths(publicCertificatesRouter as never)).toEqual(
      expect.arrayContaining(["/verify/:verificationCode"]),
    );
    expect(stackPaths(publicCertificatesRouter as never)).not.toEqual(
      expect.arrayContaining(["/verify/:verificationCode/download"]),
    );
  });
});

describe("AppError typing sanity", () => {
  it("AppError exposes code", () => {
    const err = new AppError("X", "msg", 400);
    expect(err.code).toBe("X");
  });
});
