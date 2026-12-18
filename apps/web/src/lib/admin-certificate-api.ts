import type {
  AdminCertificateItem,
  AdminCertificateRevokeBody,
  PublicCertificateVerification,
} from "@studyhouse/shared";

import { AdminApiError, adminFetchJson } from "./courses-client-api";

export const CERTIFICATE_SCHEMA_NOT_READY = "CERTIFICATE_SCHEMA_NOT_READY";

export const CERTIFICATE_SCHEMA_NOT_READY_ADMIN_MESSAGE =
  "نظام الشهادات غير جاهز في قاعدة البيانات الحالية. ستعمل هذه الصفحة بعد تطبيق هجرة قاعدة البيانات.";

type Envelope<T> = { success: true; data: T };

export type AdminCertificatesList = {
  page: number;
  pageSize: number;
  total: number;
  items: AdminCertificateItem[];
};

export type AdminCertificatesQueryInput = {
  studentId?: string;
  courseId?: string;
  status?: "ACTIVE" | "REVOKED" | "";
  dateFrom?: string;
  dateTo?: string;
  page?: number;
  limit?: number;
};

export function isCertificateSchemaNotReadyError(err: unknown): boolean {
  return (
    err instanceof AdminApiError && err.code === CERTIFICATE_SCHEMA_NOT_READY
  );
}

export function adminMessageForCertificateError(err: unknown): string {
  if (isCertificateSchemaNotReadyError(err)) {
    return CERTIFICATE_SCHEMA_NOT_READY_ADMIN_MESSAGE;
  }
  if (err instanceof AdminApiError) return err.message;
  if (err instanceof Error) return err.message;
  return "تعذّر تنفيذ طلب الشهادات.";
}

function buildQuery(query: AdminCertificatesQueryInput): string {
  const params = new URLSearchParams();
  if (query.studentId?.trim()) params.set("studentId", query.studentId.trim());
  if (query.courseId?.trim()) params.set("courseId", query.courseId.trim());
  if (query.status) params.set("status", query.status);
  if (query.dateFrom) params.set("dateFrom", query.dateFrom);
  if (query.dateTo) params.set("dateTo", query.dateTo);
  if (query.page != null) params.set("page", String(query.page));
  if (query.limit != null) params.set("limit", String(query.limit));
  const qs = params.toString();
  return qs ? `?${qs}` : "";
}

export async function listAdminCertificates(
  query: AdminCertificatesQueryInput = {},
): Promise<AdminCertificatesList> {
  const json = await adminFetchJson<Envelope<AdminCertificatesList>>(
    `/admin/certificates${buildQuery(query)}`,
  );
  return json.data;
}

export async function getAdminCertificate(
  certificateId: string,
): Promise<{ certificate: AdminCertificateItem }> {
  const json = await adminFetchJson<
    Envelope<{ certificate: AdminCertificateItem }>
  >(`/admin/certificates/${encodeURIComponent(certificateId)}`);
  return json.data;
}

export async function revokeCertificate(
  certificateId: string,
  body: AdminCertificateRevokeBody,
): Promise<{ certificate: AdminCertificateItem }> {
  const json = await adminFetchJson<
    Envelope<{ certificate: AdminCertificateItem }>
  >(`/admin/certificates/${encodeURIComponent(certificateId)}/revoke`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return json.data;
}

export type { AdminCertificateItem, PublicCertificateVerification };
export { AdminApiError };
