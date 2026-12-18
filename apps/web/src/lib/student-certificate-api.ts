import type {
  PublicCertificateVerification,
  StudentCertificateItem,
} from "@studyhouse/shared";

import {
  StudentApiError,
  studentFetchJson,
} from "./student-client-api";

export const CERTIFICATE_SCHEMA_NOT_READY = "CERTIFICATE_SCHEMA_NOT_READY";

export const CERTIFICATE_SCHEMA_NOT_READY_STUDENT_MESSAGE =
  "نظام الشهادات غير جاهز في قاعدة البيانات الحالية.";

export const CERTIFICATE_SCHEMA_NOT_READY_SOFT_MESSAGE =
  "نظام الشهادات غير متاح حالياً.";

type Envelope<T> = { success: true; data: T };

export type { StudentCertificateItem, PublicCertificateVerification };

export function isCertificateSchemaNotReadyError(err: unknown): boolean {
  return (
    err instanceof StudentApiError && err.code === CERTIFICATE_SCHEMA_NOT_READY
  );
}

export function studentMessageForCertificateError(err: unknown): string {
  if (isCertificateSchemaNotReadyError(err)) {
    return CERTIFICATE_SCHEMA_NOT_READY_STUDENT_MESSAGE;
  }
  if (err instanceof StudentApiError) return err.message;
  if (err instanceof Error) return err.message;
  return "تعذّر تحميل الشهادات.";
}

export async function listStudentCertificates(): Promise<
  StudentCertificateItem[]
> {
  const json = await studentFetchJson<
    Envelope<{ items: StudentCertificateItem[] }>
  >("/student/certificates");
  return json.data.items;
}

export async function getCourseCertificate(courseId: string): Promise<{
  created: boolean;
  certificate: StudentCertificateItem;
}> {
  const json = await studentFetchJson<
    Envelope<{ created: boolean; certificate: StudentCertificateItem }>
  >(`/student/courses/${encodeURIComponent(courseId)}/certificate`);
  return json.data;
}

export async function issueCourseCertificate(courseId: string): Promise<{
  created: boolean;
  certificate: StudentCertificateItem;
}> {
  const json = await studentFetchJson<
    Envelope<{ created: boolean; certificate: StudentCertificateItem }>
  >(`/student/courses/${encodeURIComponent(courseId)}/certificate/issue`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{}",
  });
  return json.data;
}

export { StudentApiError };
