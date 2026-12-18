export function certificateStatusLabelAr(status: string): string {
  if (status === "ACTIVE") return "فعّالة";
  if (status === "REVOKED") return "ملغاة";
  return status;
}

export type CourseCertificateUiState =
  | "issued"
  | "not_completed"
  | "ready_to_issue"
  | "requirements_pending"
  | "hidden";

/** Map API outcome + progress hint to course certificate card state. */
export function resolveCourseCertificateUiState(input: {
  hasCertificate: boolean;
  apiCode?: string | null;
  progressPercent?: number;
  softError?: boolean;
}): CourseCertificateUiState {
  if (input.hasCertificate) return "issued";
  if (input.softError) return "hidden";
  const code = input.apiCode ?? null;
  if (code === "FINAL_ASSESSMENT_NOT_PASSED") return "requirements_pending";
  if (
    code === "ENROLLMENT_NOT_COMPLETED" ||
    code === "CERTIFICATE_NOT_FOUND" ||
    code === "NOT_FOUND"
  ) {
    if ((input.progressPercent ?? 0) >= 100) return "ready_to_issue";
    return "not_completed";
  }
  if ((input.progressPercent ?? 0) >= 100) return "ready_to_issue";
  if (code) return "not_completed";
  return "hidden";
}

export type PublicVerificationUiState =
  | "loading"
  | "active"
  | "revoked"
  | "invalid"
  | "schema_not_ready";

export function resolvePublicVerificationUiState(input: {
  loading: boolean;
  errorCode?: string | null;
  valid?: boolean | null;
  status?: string | null;
}): PublicVerificationUiState {
  if (input.loading) return "loading";
  if (input.errorCode === "CERTIFICATE_SCHEMA_NOT_READY") {
    return "schema_not_ready";
  }
  if (input.status === "REVOKED") return "revoked";
  if (input.status === "ACTIVE" && input.valid) return "active";
  if (
    input.errorCode === "CERTIFICATE_NOT_FOUND" ||
    input.errorCode === "NOT_FOUND" ||
    input.valid === false ||
    input.valid == null
  ) {
    return "invalid";
  }
  return "invalid";
}

export const PUBLIC_VERIFICATION_MESSAGES = {
  loading: "جاري التحقق من الشهادة...",
  active: "الشهادة صحيحة",
  revoked: "الشهادة ملغاة",
  invalid: "لم يتم العثور على شهادة بهذا الرمز.",
  schemaNotReady: "نظام الشهادات غير جاهز في قاعدة البيانات الحالية.",
} as const;

export function certificateVerificationHref(verificationCode: string): string {
  return `/certificates/verify/${encodeURIComponent(verificationCode)}`;
}

export const CERTIFICATE_REVOKE_REASON_MIN_LENGTH = 10;

export function validateCertificateRevokeReason(reason: string): string | null {
  const trimmed = reason.trim();
  if (trimmed.length < CERTIFICATE_REVOKE_REASON_MIN_LENGTH) {
    return `سبب الإلغاء مطلوب ويجب أن يكون واضحاً (على الأقل ${CERTIFICATE_REVOKE_REASON_MIN_LENGTH} أحرف).`;
  }
  return null;
}

export function formatCertificateDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("ar-EG", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

/** Guard: public verification payloads must not carry private fields. */
export function publicVerificationLeaksPrivateData(
  payload: Record<string, unknown>,
): boolean {
  const forbidden = [
    "email",
    "studentEmail",
    "studentId",
    "enrollmentId",
    "userId",
    "pdfPath",
    "metadata",
  ];
  return forbidden.some((k) => k in payload && payload[k] != null);
}

export function buildAdminCertificatesQueryString(input: {
  studentId?: string;
  courseId?: string;
  status?: string;
  dateFrom?: string;
  dateTo?: string;
  page?: number;
  limit?: number;
}): string {
  const params = new URLSearchParams();
  if (input.studentId?.trim()) params.set("studentId", input.studentId.trim());
  if (input.courseId?.trim()) params.set("courseId", input.courseId.trim());
  if (input.status) params.set("status", input.status);
  if (input.dateFrom) params.set("dateFrom", input.dateFrom);
  if (input.dateTo) params.set("dateTo", input.dateTo);
  if (input.page != null) params.set("page", String(input.page));
  if (input.limit != null) params.set("limit", String(input.limit));
  const qs = params.toString();
  return qs ? `?${qs}` : "";
}

/** Phase 6C: public PDF download is intentionally not exposed. */
export const PUBLIC_CERTIFICATE_PDF_DOWNLOAD_ENABLED = false;

export function studentCertificatePdfDownloadPath(
  certificateId: string,
): string {
  return `/student/certificates/${encodeURIComponent(certificateId)}/download`;
}

export function adminCertificatePdfDownloadPath(
  certificateId: string,
): string {
  return `/admin/certificates/${encodeURIComponent(certificateId)}/download`;
}

export function canStudentDownloadCertificatePdf(status: string): boolean {
  return status === "ACTIVE";
}

export function studentCertificatePdfDisabledReason(
  status: string,
): string | null {
  if (status === "REVOKED") return "لا يمكن تحميل شهادة ملغاة.";
  if (status !== "ACTIVE") return "التحميل متاح للشهادات الفعّالة فقط.";
  return null;
}

export function certificatePdfFileName(certificateNumber: string): string {
  const safe = certificateNumber.replace(/[^\w.-]+/g, "_");
  return `studyzhouse-certificate-${safe}.pdf`;
}

export function completionSourceLabelAr(
  source: string | null | undefined,
): string | null {
  if (!source) return null;
  switch (source) {
    case "COURSE_FINAL_PASS":
      return "اجتياز الاختبار النهائي";
    case "ADMIN_OVERRIDE":
      return "إكمال إداري";
    case "LESSONS_ONLY":
      return "إكمال الدروس";
    default:
      return "إكمال الكورس";
  }
}

export const CERTIFICATE_PDF_SCHEMA_NOT_READY_MESSAGE =
  "نظام الشهادات غير جاهز حالياً.";

/**
 * Blob download for protected certificate PDF endpoints (credentials included).
 */
export async function downloadCertificatePdfBlob(
  apiPath: string,
  fileName: string,
): Promise<void> {
  const res = await fetch(`/api/v1${apiPath}`, {
    method: "GET",
    credentials: "include",
  });

  if (!res.ok) {
    let message = "تعذّر تحميل ملف الشهادة.";
    let code: string | undefined;
    try {
      const json = (await res.json()) as {
        error?: { message?: string; code?: string };
      };
      if (json.error?.message) message = json.error.message;
      code = json.error?.code;
    } catch {
      // ignore non-JSON
    }
    if (code === "CERTIFICATE_SCHEMA_NOT_READY") {
      throw new Error(CERTIFICATE_PDF_SCHEMA_NOT_READY_MESSAGE);
    }
    throw new Error(message);
  }

  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  try {
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName;
    a.rel = "noopener";
    document.body.appendChild(a);
    a.click();
    a.remove();
  } finally {
    URL.revokeObjectURL(url);
  }
}

