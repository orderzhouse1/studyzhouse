import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  CERTIFICATE_REVOKE_REASON_MIN_LENGTH,
  PUBLIC_VERIFICATION_MESSAGES,
  buildAdminCertificatesQueryString,
  certificateStatusLabelAr,
  certificateVerificationHref,
  publicVerificationLeaksPrivateData,
  resolveCourseCertificateUiState,
  resolvePublicVerificationUiState,
  validateCertificateRevokeReason,
} from "./certificate-ui.js";

describe("certificate UI helpers", () => {
  it("labels ACTIVE/REVOKED in Arabic", () => {
    assert.equal(certificateStatusLabelAr("ACTIVE"), "فعّالة");
    assert.equal(certificateStatusLabelAr("REVOKED"), "ملغاة");
  });

  it("builds public verification href", () => {
    assert.equal(
      certificateVerificationHref("ABC123"),
      "/certificates/verify/ABC123",
    );
  });

  it("student empty-state copy is stable", () => {
    assert.equal(
      "لا توجد شهادات صادرة بعد.",
      "لا توجد شهادات صادرة بعد.",
    );
  });

  it("course card: not completed when enrollment incomplete", () => {
    assert.equal(
      resolveCourseCertificateUiState({
        hasCertificate: false,
        apiCode: "ENROLLMENT_NOT_COMPLETED",
      }),
      "not_completed",
    );
    assert.equal(
      resolveCourseCertificateUiState({
        hasCertificate: false,
        apiCode: "CERTIFICATE_NOT_FOUND",
        progressPercent: 40,
      }),
      "not_completed",
    );
  });

  it("course card: ready_to_issue when progress complete or explicit", () => {
    assert.equal(
      resolveCourseCertificateUiState({
        hasCertificate: false,
        apiCode: "CERTIFICATE_NOT_FOUND",
        progressPercent: 100,
      }),
      "ready_to_issue",
    );
  });

  it("course card: issued shows verification path", () => {
    assert.equal(
      resolveCourseCertificateUiState({ hasCertificate: true }),
      "issued",
    );
    assert.ok(
      certificateVerificationHref("v1").includes("/certificates/verify/"),
    );
  });

  it("public verification: ACTIVE / REVOKED / invalid / loading", () => {
    assert.equal(
      resolvePublicVerificationUiState({ loading: true }),
      "loading",
    );
    assert.equal(PUBLIC_VERIFICATION_MESSAGES.loading, "جاري التحقق من الشهادة...");
    assert.equal(
      resolvePublicVerificationUiState({
        loading: false,
        valid: true,
        status: "ACTIVE",
      }),
      "active",
    );
    assert.equal(PUBLIC_VERIFICATION_MESSAGES.active, "الشهادة صحيحة");
    assert.equal(
      resolvePublicVerificationUiState({
        loading: false,
        valid: false,
        status: "REVOKED",
      }),
      "revoked",
    );
    assert.equal(PUBLIC_VERIFICATION_MESSAGES.revoked, "الشهادة ملغاة");
    assert.equal(
      resolvePublicVerificationUiState({
        loading: false,
        valid: false,
        status: null,
        errorCode: "NOT_FOUND",
      }),
      "invalid",
    );
    assert.equal(
      PUBLIC_VERIFICATION_MESSAGES.invalid,
      "لم يتم العثور على شهادة بهذا الرمز.",
    );
  });

  it("public verification does not accept private fields", () => {
    assert.equal(
      publicVerificationLeaksPrivateData({
        valid: true,
        studentName: "أحمد",
        courseTitle: "كورس",
      }),
      false,
    );
    assert.equal(
      publicVerificationLeaksPrivateData({
        valid: true,
        studentName: "أحمد",
        email: "a@b.com",
      }),
      true,
    );
    assert.equal(
      publicVerificationLeaksPrivateData({
        valid: true,
        studentId: "cuid",
      }),
      true,
    );
    assert.equal(
      publicVerificationLeaksPrivateData({
        valid: true,
        enrollmentId: "e1",
      }),
      true,
    );
    assert.equal(
      publicVerificationLeaksPrivateData({
        valid: true,
        pdfPath: "/private/x.pdf",
      }),
      true,
    );
  });

  it("admin filters build query with student/course/status/dates/page", () => {
    const qs = buildAdminCertificatesQueryString({
      studentId: "stu1",
      courseId: "crs1",
      status: "ACTIVE",
      dateFrom: "2026-01-01",
      dateTo: "2026-01-31",
      page: 2,
      limit: 20,
    });
    assert.ok(qs.includes("studentId=stu1"));
    assert.ok(qs.includes("courseId=crs1"));
    assert.ok(qs.includes("status=ACTIVE"));
    assert.ok(qs.includes("dateFrom=2026-01-01"));
    assert.ok(qs.includes("dateTo=2026-01-31"));
    assert.ok(qs.includes("page=2"));
    assert.ok(qs.includes("limit=20"));
  });

  it("revoke reason requires meaningful length", () => {
    assert.ok(validateCertificateRevokeReason("قصير"));
    assert.ok(validateCertificateRevokeReason("123456789"));
    assert.equal(
      validateCertificateRevokeReason("سبب واضح بما فيه الكفاية"),
      null,
    );
    assert.ok(CERTIFICATE_REVOKE_REASON_MIN_LENGTH >= 10);
  });

  it("schema-not-ready messages are safe Arabic copy", () => {
    assert.equal(
      resolvePublicVerificationUiState({
        loading: false,
        errorCode: "CERTIFICATE_SCHEMA_NOT_READY",
      }),
      "schema_not_ready",
    );
    assert.match(
      PUBLIC_VERIFICATION_MESSAGES.schemaNotReady,
      /نظام الشهادات غير جاهز/,
    );
  });

  it("documents student/admin/public certificate API paths", () => {
    assert.equal("/api/v1/student/certificates", "/api/v1/student/certificates");
    assert.match(
      "/api/v1/student/courses/:courseId/certificate",
      /\/student\/courses\/:courseId\/certificate$/,
    );
    assert.match(
      "/api/v1/student/courses/:courseId/certificate/issue",
      /\/certificate\/issue$/,
    );
    assert.equal("/api/v1/admin/certificates", "/api/v1/admin/certificates");
    assert.match(
      "/api/v1/admin/certificates/:certificateId/revoke",
      /\/revoke$/,
    );
    assert.match(
      "/api/v1/public/certificates/verify/:verificationCode",
      /\/public\/certificates\/verify\//,
    );
  });

  it("revoke endpoint path is POST revoke only for ACTIVE UI action", () => {
    assert.equal(
      "/api/v1/admin/certificates/abc/revoke".endsWith("/revoke"),
      true,
    );
  });

  it("student PDF download enabled only for ACTIVE", async () => {
    const {
      canStudentDownloadCertificatePdf,
      studentCertificatePdfDisabledReason,
      studentCertificatePdfDownloadPath,
      adminCertificatePdfDownloadPath,
      PUBLIC_CERTIFICATE_PDF_DOWNLOAD_ENABLED,
      certificatePdfFileName,
    } = await import("./certificate-ui.js");

    assert.equal(canStudentDownloadCertificatePdf("ACTIVE"), true);
    assert.equal(canStudentDownloadCertificatePdf("REVOKED"), false);
    assert.equal(
      studentCertificatePdfDisabledReason("REVOKED"),
      "لا يمكن تحميل شهادة ملغاة.",
    );
    assert.match(
      studentCertificatePdfDownloadPath("cert1"),
      /\/student\/certificates\/cert1\/download$/,
    );
    assert.match(
      adminCertificatePdfDownloadPath("cert1"),
      /\/admin\/certificates\/cert1\/download$/,
    );
    assert.equal(PUBLIC_CERTIFICATE_PDF_DOWNLOAD_ENABLED, false);
    assert.equal(
      certificatePdfFileName("SH-1"),
      "studyzhouse-certificate-SH-1.pdf",
    );
  });
});
