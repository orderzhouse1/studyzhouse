import { AdminApiError, adminFetchJson } from "@/lib/courses-client-api";

export type FinalEligibilityCode =
  | "available_normally"
  | "available_by_override"
  | "locked_prerequisites"
  | "submitted"
  | "no_final_assessment"
  | "unpublished_or_disabled"
  | "enrollment_inactive";

export type EnrollmentProgressControl = {
  student: { id: string; fullName: string; email: string };
  enrollment: {
    id: string;
    status: string;
    progressPercent: number;
    source: string;
    finalAssessmentAccessOverrideAt: string | null;
    finalAssessmentAccessOverrideReason: string | null;
  };
  course: { id: string; title: string; slug: string; status: string };
  progress: {
    completedLessons: number;
    totalLessons: number;
    progressPercent: number;
    remainingLessons: number;
  };
  finalAssessment: null | {
    id: string;
    title: string;
    isEnabled: boolean;
    deliveryMode: string;
    geminiEvaluationEnabled?: boolean;
  };
  finalEligibility: {
    code: FinalEligibilityCode;
    reason: string;
    locked: boolean;
    overrideActive: boolean;
    unmetPrerequisites: string[];
  };
  submission: null | {
    id: string;
    reviewStatus: string;
    submittedAt: string | null;
  };
  lessons: Array<{
    id: string;
    title: string;
    isRequired: boolean;
    sectionTitle: string | null;
    isCompleted: boolean;
    adminCompleted: boolean;
    completedAt: string | null;
    watchedSeconds: number;
  }>;
};

type Envelope<T> = { success: true; data: T };

function path(studentId: string, enrollmentId: string, suffix = ""): string {
  return `/super-admin/students/${studentId}/enrollments/${enrollmentId}${suffix}`;
}

export async function fetchEnrollmentProgressControl(
  studentId: string,
  enrollmentId: string,
): Promise<EnrollmentProgressControl> {
  const json = await adminFetchJson<Envelope<EnrollmentProgressControl>>(
    path(studentId, enrollmentId, "/progress-control"),
  );
  return json.data;
}

async function postWithReason(
  url: string,
  reason: string,
): Promise<EnrollmentProgressControl> {
  const json = await adminFetchJson<Envelope<EnrollmentProgressControl>>(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ reason }),
  });
  return json.data;
}

export async function completeRemainingLessons(
  studentId: string,
  enrollmentId: string,
  reason: string,
): Promise<EnrollmentProgressControl> {
  return postWithReason(
    path(studentId, enrollmentId, "/complete-remaining-lessons"),
    reason,
  );
}

export async function markLessonComplete(
  studentId: string,
  enrollmentId: string,
  lessonId: string,
  reason: string,
): Promise<EnrollmentProgressControl> {
  return postWithReason(
    path(studentId, enrollmentId, `/lessons/${lessonId}/complete`),
    reason,
  );
}

export async function revertAdminLessonCompletion(
  studentId: string,
  enrollmentId: string,
  lessonId: string,
  reason: string,
): Promise<EnrollmentProgressControl> {
  return postWithReason(
    path(
      studentId,
      enrollmentId,
      `/lessons/${lessonId}/revert-admin-completion`,
    ),
    reason,
  );
}

export async function grantFinalAssessmentAccess(
  studentId: string,
  enrollmentId: string,
  reason: string,
): Promise<EnrollmentProgressControl> {
  return postWithReason(
    path(studentId, enrollmentId, "/final-assessment-access/grant"),
    reason,
  );
}

export async function revokeFinalAssessmentAccess(
  studentId: string,
  enrollmentId: string,
  reason: string,
): Promise<EnrollmentProgressControl> {
  return postWithReason(
    path(studentId, enrollmentId, "/final-assessment-access/revoke"),
    reason,
  );
}

export function progressApiErrorMessage(e: unknown): string {
  if (e instanceof AdminApiError) return e.message;
  if (e instanceof Error) return e.message;
  return "تعذّر تنفيذ العملية.";
}

export function eligibilityLabelAr(code: FinalEligibilityCode): string {
  switch (code) {
    case "available_normally":
      return "متاح وفق الشروط العادية";
    case "available_by_override":
      return "متاح باستثناء إداري";
    case "locked_prerequisites":
      return "مقفول — متطلبات غير مكتملة";
    case "submitted":
      return "تم التسليم مسبقاً";
    case "no_final_assessment":
      return "لا يوجد اختبار نهائي";
    case "unpublished_or_disabled":
      return "الاختبار غير مفعّل";
    case "enrollment_inactive":
      return "التسجيل غير نشط";
    default:
      return code;
  }
}
