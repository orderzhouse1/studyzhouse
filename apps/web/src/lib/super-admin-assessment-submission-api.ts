import { AdminApiError, adminFetchJson } from "./courses-client-api";

type Envelope<T> = { success: true; data: T; meta?: ListMeta };

type ListMeta = {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
};

export type SuperAdminSubmissionStudentRow = {
  userId: string;
  fullName: string;
  email: string;
  submissionCount: number;
  courseCount: number;
  lastSubmittedAt: string | null;
  pendingReviewCount: number;
  reviewedCount: number;
};

export type SuperAdminSubmissionFileMeta = {
  fileName: string | null;
  mimeType: string | null;
  fileSize: number | null;
  provider: string | null;
  downloadPath: string;
};

export type SuperAdminGroupedSubmission = {
  submissionId: string;
  assessmentId: string;
  assessmentTitle: string;
  scope: "LESSON_QUIZ" | "COURSE_FINAL";
  deliveryMode: string;
  lessonId: string | null;
  lessonTitle: string | null;
  lessonSortOrder: number | null;
  submittedAt: string;
  reviewStatus: string;
  uiStatus: string;
  score: number | null;
  passed: boolean | null;
  submissionText: string | null;
  aiEvaluationText: string | null;
  submissionFile: SuperAdminSubmissionFileMeta | null;
  aiEvaluationFile: SuperAdminSubmissionFileMeta | null;
  reviewerNotes: string | null;
  reviewedAt: string | null;
};

export type SuperAdminStudentSubmissionsGrouped = {
  student: { userId: string; fullName: string; email: string };
  courses: Array<{
    courseId: string;
    courseTitle: string;
    courseSlug: string | null;
    courseFinal: SuperAdminGroupedSubmission | null;
    lessonQuizzes: SuperAdminGroupedSubmission[];
  }>;
};

export async function listSuperAdminSubmissionStudents(params: {
  page: number;
  pageSize?: number;
  search?: string;
  reviewStatus?: string;
}): Promise<{ items: SuperAdminSubmissionStudentRow[]; meta: ListMeta }> {
  const qs = new URLSearchParams();
  qs.set("page", String(params.page));
  qs.set("pageSize", String(params.pageSize ?? 20));
  if (params.search?.trim()) qs.set("search", params.search.trim());
  if (params.reviewStatus) qs.set("reviewStatus", params.reviewStatus);
  const json = await adminFetchJson<
    Envelope<{ items: SuperAdminSubmissionStudentRow[] }> & { meta: ListMeta }
  >(`/super-admin/assessment-submissions/students?${qs.toString()}`);
  return { items: json.data.items, meta: json.meta };
}

export async function getSuperAdminStudentSubmissions(
  userId: string,
): Promise<SuperAdminStudentSubmissionsGrouped> {
  const json = await adminFetchJson<
    Envelope<SuperAdminStudentSubmissionsGrouped>
  >(`/super-admin/assessment-submissions/students/${encodeURIComponent(userId)}`);
  return json.data;
}

export async function reviewSuperAdminAssessmentSubmission(
  submissionId: string,
  body: { reviewStatus: string; reviewerNotes?: string | null },
): Promise<{ message: string }> {
  const json = await adminFetchJson<Envelope<{ message: string }>>(
    `/super-admin/assessment-submissions/${encodeURIComponent(submissionId)}/review`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    },
  );
  return json.data;
}

export function superAdminSubmissionFileUrl(downloadPath: string): string {
  return `/api/v1${downloadPath}`;
}

export function messageForSuperAdminSubmissionError(err: unknown): string {
  if (err instanceof AdminApiError) return err.message;
  return "تعذّر تحميل نتائج الاختبارات.";
}
