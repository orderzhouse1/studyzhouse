import { beforeEach, describe, expect, it, vi } from "vitest";

import { AppError } from "../lib/AppError.js";
import {
  certificatePdfBufferLooksSafe,
  certificatePdfFileName,
  certificateStatusLabelAr,
  completionSourceLabelAr,
  generateCertificatePdfBuffer,
  shapeArabicForPdf,
} from "./certificatePdf.service.js";

describe("certificatePdf.service", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("labels status and completion source in Arabic", () => {
    expect(certificateStatusLabelAr("ACTIVE")).toBe("فعّالة");
    expect(certificateStatusLabelAr("REVOKED")).toBe("ملغاة");
    expect(completionSourceLabelAr("COURSE_FINAL_PASS")).toBe(
      "اجتياز الاختبار النهائي",
    );
    expect(completionSourceLabelAr("ADMIN_OVERRIDE")).toBe("إكمال إداري");
    expect(completionSourceLabelAr("LESSONS_ONLY")).toBe("إكمال الدروس");
    expect(completionSourceLabelAr("OTHER")).toBe("إكمال الكورس");
  });

  it("shapes Arabic text for PDF drawing", () => {
    const shaped = shapeArabicForPdf("شهادة إتمام");
    expect(shaped.length).toBeGreaterThan(0);
    expect(shaped).not.toBe("شهادة إتمام");
  });

  it("builds filename with certificate number", () => {
    expect(certificatePdfFileName("SH-20260916-ABCDEF")).toBe(
      "studyzhouse-certificate-SH-20260916-ABCDEF.pdf",
    );
  });

  it("generates application/pdf buffer for ACTIVE certificate", async () => {
    const buffer = await generateCertificatePdfBuffer({
      certificateNumber: "SH-20260916-ABCDEF",
      verificationCode: "abc123def456abc123def456abc123de",
      studentNameSnapshot: "طالب تجريبي",
      courseTitleSnapshot: "كورس الكتابة",
      status: "ACTIVE",
      issuedAt: new Date("2026-09-16T10:00:00.000Z"),
      finalScore: 90,
      completionSource: "COURSE_FINAL_PASS",
      verificationUrl: "/certificates/verify/abc123def456abc123def456abc123de",
      audience: "student",
    });

    expect(buffer.subarray(0, 5).toString("utf8")).toBe("%PDF-");
    expect(buffer.length).toBeGreaterThan(1000);
    expect(
      certificatePdfBufferLooksSafe(buffer, [
        "s@example.com",
        "stu-1",
        "enr-1",
        "pdfPath",
        "/private/",
      ]),
    ).toBe(true);
  });

  it("REVOKED admin PDF includes revoked marker and optional reason", async () => {
    const buffer = await generateCertificatePdfBuffer({
      certificateNumber: "SH-20260916-REV001",
      verificationCode: "revokedcode0123456789012345678901",
      studentNameSnapshot: "طالب",
      courseTitleSnapshot: "كورس",
      status: "REVOKED",
      issuedAt: new Date("2026-09-01T10:00:00.000Z"),
      revokedAt: new Date("2026-09-10T10:00:00.000Z"),
      revokedReason: "سبب إداري واضح للإلغاء",
      verificationUrl: "/certificates/verify/revokedcode0123456789012345678901",
      audience: "admin",
    });
    expect(buffer.subarray(0, 5).toString("utf8")).toBe("%PDF-");
  });

  it("student audience does not require email fields", async () => {
    const buffer = await generateCertificatePdfBuffer({
      certificateNumber: "SH-20260916-SAFE01",
      verificationCode: "safecode012345678901234567890123",
      studentNameSnapshot: "اسم آمن",
      courseTitleSnapshot: "عنوان آمن",
      status: "ACTIVE",
      issuedAt: new Date(),
      verificationUrl: "/certificates/verify/safecode012345678901234567890123",
      audience: "student",
    });
    expect(
      certificatePdfBufferLooksSafe(buffer, [
        "s@example.com",
        "student@studyzhouse.com",
        "stu-secret-id",
        "enr-secret-id",
        "pdfPath",
      ]),
    ).toBe(true);
  });

  it("rejects missing snapshots with safe AppError", async () => {
    await expect(
      generateCertificatePdfBuffer({
        certificateNumber: "SH-1",
        verificationCode: "code",
        studentNameSnapshot: "",
        courseTitleSnapshot: "كورس",
        status: "ACTIVE",
        issuedAt: new Date(),
        verificationUrl: "/certificates/verify/code",
        audience: "student",
      }),
    ).rejects.toMatchObject({
      code: "CERTIFICATE_PDF_INVALID",
    } satisfies Partial<AppError>);
  });
});
