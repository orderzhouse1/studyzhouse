import type {
  AdminAssessmentChoiceCreateBody,
  AdminAssessmentChoicePatchBody,
  AdminAssessmentAuditorPromptPatchBody,
  AdminAssessmentPdfUploadBody,
  AdminAssessmentQuestionCreateBody,
  AdminAssessmentQuestionPatchBody,
  AdminCourseFinalUpsertBody,
  AdminLessonQuizUpsertBody,
  AssessmentDeliveryModeInput,
  AssessmentQuestionTypeInput,
} from "@studyhouse/shared";

import { AdminApiError, adminFetchJson } from "@/lib/courses-client-api";

export const ASSESSMENT_SCHEMA_NOT_READY = "ASSESSMENT_SCHEMA_NOT_READY";

export const ASSESSMENT_SCHEMA_NOT_READY_ADMIN_MESSAGE =
  "نظام الاختبارات غير جاهز في قاعدة البيانات الحالية. يمكن مراجعة الواجهة، لكن لن تعمل البيانات حتى تطبيق الهجرة.";

export const ASSESSMENT_SCHEMA_NOT_READY_ATTEMPTS_MESSAGE =
  "نظام الاختبارات غير جاهز في قاعدة البيانات الحالية. ستعمل هذه الصفحة بعد تطبيق هجرة قاعدة البيانات.";

export const GRANT_EXTRA_ATTEMPT_NOT_IMPLEMENTED_MESSAGE =
  "منح محاولة إضافية غير مفعّل بعد في هذه النسخة.";

type Envelope<T> = { success: true; data: T };

export type AdminAssessmentChoice = {
  id: string;
  questionId: string;
  choiceText: string;
  isCorrect: boolean;
  sortOrder: number;
};

export type AdminAssessmentQuestion = {
  id: string;
  assessmentId: string;
  questionText: string;
  questionType: AssessmentQuestionTypeInput;
  points: number;
  sortOrder: number;
  isActive: boolean;
  explanation: string | null;
  choices: AdminAssessmentChoice[];
};

export type AdminAssessmentRecord = {
  id: string;
  courseId: string;
  lessonId: string | null;
  scope: "LESSON_QUIZ" | "COURSE_FINAL";
  title: string;
  description: string | null;
  deliveryMode: AssessmentDeliveryModeInput;
  isEnabled: boolean;
  passingScore: number;
  maxAttempts: number;
  timeLimitMinutes: number | null;
  randomizeQuestions: boolean;
  randomizeChoices: boolean;
  showResultImmediately: boolean;
  allowAnswerReview: boolean;
  blocksLessonCompletion: boolean;
  isRequiredForCourseProgress: boolean;
  hasAssignmentPdf: boolean;
  /** none = never uploaded; available = downloadable; missing = metadata exists but file is gone. */
  assignmentPdfStatus?: AdminAssessmentPdfStatus;
  assignmentPdfOriginalName: string | null;
  assignmentPdfSize: number | null;
  assignmentPdfUploadedAt: string | null;
  assignmentInstructions: string | null;
  selfEvaluationEnabled: boolean;
  requiresStudentConfirmation: boolean;
  geminiEvaluationEnabled?: boolean;
  geminiMaxEvaluationsPerStudent?: number;
  createdAt: string;
  updatedAt: string;
  attemptsCount?: number;
  questions?: AdminAssessmentQuestion[];
};

export type AdminAssessmentEnableValidation = {
  ok: boolean;
  errors: string[];
  activeQuestionCount: number;
  totalPoints: number;
};

export type AdminFinalAssessmentView = {
  assessment: AdminAssessmentRecord | null;
  questionCount: number;
  activeQuestionCount: number;
  attemptsCount: number;
  enableValidation: AdminAssessmentEnableValidation | null;
};

export type AdminLessonAssessmentView = {
  lessonId: string;
  courseId: string;
  assessment: AdminAssessmentRecord | null;
  questionCount: number;
  activeQuestionCount: number;
  attemptsCount: number;
  enableValidation: AdminAssessmentEnableValidation | null;
};

export function isAssessmentSchemaNotReadyError(err: unknown): boolean {
  return (
    err instanceof AdminApiError && err.code === ASSESSMENT_SCHEMA_NOT_READY
  );
}

export function adminMessageForAssessmentError(err: unknown): string {
  if (isAssessmentSchemaNotReadyError(err)) {
    return ASSESSMENT_SCHEMA_NOT_READY_ADMIN_MESSAGE;
  }
  if (err instanceof AdminApiError && err.code === "NOT_IMPLEMENTED") {
    return GRANT_EXTRA_ATTEMPT_NOT_IMPLEMENTED_MESSAGE;
  }
  if (err instanceof AdminApiError) return err.message;
  if (err instanceof Error) return err.message;
  return "تعذّر تنفيذ طلب الاختبارات.";
}

export type AdminAssessmentAuditorPrompt = {
  key: string;
  promptText: string;
  isDefault: boolean;
  updatedAt: string | null;
};

export type AdminAssessmentPdfStatus = "none" | "available" | "missing";

export type AdminAssessmentPdfUploadResult = {
  assessmentId: string;
  assignmentPdfOriginalName: string | null;
  assignmentPdfSize: number | null;
  assignmentPdfUploadedAt: string | null;
  assignmentPdfStatus: AdminAssessmentPdfStatus;
  hasAssignmentPdf: boolean;
};

export function adminAssessmentPdfDownloadPath(assessmentId: string): string {
  return `/admin/assessments/${encodeURIComponent(assessmentId)}/assignment-pdf/download`;
}

/** Confirms the stored PDF resolves end-to-end without downloading the whole body. */
export async function checkAssessmentPdfDownloadable(
  assessmentId: string,
): Promise<boolean> {
  const controller = new AbortController();
  try {
    const response = await fetch(
      `/api/v1${adminAssessmentPdfDownloadPath(assessmentId)}`,
      { credentials: "include", signal: controller.signal },
    );
    return response.ok;
  } catch {
    return false;
  } finally {
    controller.abort();
  }
}

export async function uploadAssessmentPdf(
  assessmentId: string,
  body: AdminAssessmentPdfUploadBody,
): Promise<AdminAssessmentPdfUploadResult> {
  const json = await adminFetchJson<Envelope<AdminAssessmentPdfUploadResult>>(
    `/admin/assessments/${encodeURIComponent(assessmentId)}/assignment-pdf`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    },
  );
  return json.data;
}

export type AdminAssignmentFile = {
  id: string | null;
  source: "stored" | "legacy";
  originalFileName: string;
  label: string | null;
  mimeType: string;
  size: number | null;
  sortOrder: number;
  status: "available" | "missing";
  createdAt: string | null;
  canDelete: boolean;
  canRename: boolean;
};

export type AdminAssignmentFilesResult = {
  assessmentId: string;
  files: AdminAssignmentFile[];
  hasAssignmentFiles: boolean;
  missingCount: number;
};

export async function listAssessmentAssignmentFiles(
  assessmentId: string,
): Promise<AdminAssignmentFilesResult> {
  const json = await adminFetchJson<Envelope<AdminAssignmentFilesResult>>(
    `/admin/assessments/${encodeURIComponent(assessmentId)}/assignment-files`,
  );
  return json.data;
}

export async function uploadAssessmentAssignmentFiles(
  assessmentId: string,
  body: {
    files: Array<{ fileBase64: string; fileName?: string; label?: string | null }>;
  },
): Promise<AdminAssignmentFilesResult> {
  const json = await adminFetchJson<Envelope<AdminAssignmentFilesResult>>(
    `/admin/assessments/${encodeURIComponent(assessmentId)}/assignment-files`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    },
  );
  return json.data;
}

export function adminAssessmentFileDownloadPath(
  assessmentId: string,
  fileId: string,
): string {
  return `/admin/assessments/${encodeURIComponent(assessmentId)}/assignment-files/${encodeURIComponent(fileId)}/download`;
}

export async function checkAssessmentFileDownloadable(
  assessmentId: string,
  fileId: string,
): Promise<boolean> {
  const controller = new AbortController();
  try {
    const response = await fetch(
      `/api/v1${adminAssessmentFileDownloadPath(assessmentId, fileId)}`,
      { credentials: "include", signal: controller.signal },
    );
    return response.ok;
  } catch {
    return false;
  } finally {
    controller.abort();
  }
}

export async function updateAssessmentAssignmentFileLabel(
  assessmentId: string,
  fileId: string,
  label: string | null,
): Promise<AdminAssignmentFilesResult> {
  const json = await adminFetchJson<Envelope<AdminAssignmentFilesResult>>(
    `/admin/assessments/${encodeURIComponent(assessmentId)}/assignment-files/${encodeURIComponent(fileId)}`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ label }),
    },
  );
  return json.data;
}

export async function deleteAssessmentAssignmentFile(
  assessmentId: string,
  fileId: string,
): Promise<AdminAssignmentFilesResult> {
  const json = await adminFetchJson<Envelope<AdminAssignmentFilesResult>>(
    `/admin/assessments/${encodeURIComponent(assessmentId)}/assignment-files/${encodeURIComponent(fileId)}`,
    { method: "DELETE" },
  );
  return json.data;
}

export async function reorderAssessmentAssignmentFiles(
  assessmentId: string,
  fileIds: string[],
): Promise<AdminAssignmentFilesResult> {
  const json = await adminFetchJson<Envelope<AdminAssignmentFilesResult>>(
    `/admin/assessments/${encodeURIComponent(assessmentId)}/assignment-files/reorder`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ fileIds }),
    },
  );
  return json.data;
}

export async function getAssessmentAuditorPrompt(): Promise<AdminAssessmentAuditorPrompt> {
  const json = await adminFetchJson<Envelope<AdminAssessmentAuditorPrompt>>(
    "/admin/assessment-auditor-prompt",
  );
  return json.data;
}

export async function updateAssessmentAuditorPrompt(
  body: AdminAssessmentAuditorPromptPatchBody,
): Promise<AdminAssessmentAuditorPrompt> {
  const json = await adminFetchJson<Envelope<AdminAssessmentAuditorPrompt>>(
    "/admin/assessment-auditor-prompt",
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    },
  );
  return json.data;
}

export async function getCourseFinalAssessment(
  courseId: string,
): Promise<AdminFinalAssessmentView> {
  const json = await adminFetchJson<Envelope<AdminFinalAssessmentView>>(
    `/admin/courses/${encodeURIComponent(courseId)}/final-assessment`,
  );
  return json.data;
}

export async function updateCourseFinalAssessment(
  courseId: string,
  body: AdminCourseFinalUpsertBody,
): Promise<{ created: boolean; assessment: AdminAssessmentRecord }> {
  const json = await adminFetchJson<
    Envelope<{ created: boolean; assessment: AdminAssessmentRecord }>
  >(`/admin/courses/${encodeURIComponent(courseId)}/final-assessment`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return json.data;
}

export async function getLessonAssessment(
  lessonId: string,
): Promise<AdminLessonAssessmentView> {
  const json = await adminFetchJson<Envelope<AdminLessonAssessmentView>>(
    `/admin/lessons/${encodeURIComponent(lessonId)}/assessment`,
  );
  return json.data;
}

export async function updateLessonAssessment(
  lessonId: string,
  body: AdminLessonQuizUpsertBody,
): Promise<{
  created: boolean;
  courseId: string;
  assessment: AdminAssessmentRecord;
}> {
  const json = await adminFetchJson<
    Envelope<{
      created: boolean;
      courseId: string;
      assessment: AdminAssessmentRecord;
    }>
  >(`/admin/lessons/${encodeURIComponent(lessonId)}/assessment`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return json.data;
}

export async function listAssessmentQuestions(
  assessmentId: string,
): Promise<AdminAssessmentQuestion[]> {
  const json = await adminFetchJson<
    Envelope<{ assessmentId: string; questions: AdminAssessmentQuestion[] }>
  >(`/admin/assessments/${encodeURIComponent(assessmentId)}/questions`);
  return json.data.questions;
}

export async function createAssessmentQuestion(
  assessmentId: string,
  body: AdminAssessmentQuestionCreateBody,
): Promise<AdminAssessmentQuestion> {
  const json = await adminFetchJson<
    Envelope<{ question: AdminAssessmentQuestion }>
  >(`/admin/assessments/${encodeURIComponent(assessmentId)}/questions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return json.data.question;
}

export async function updateAssessmentQuestion(
  questionId: string,
  body: AdminAssessmentQuestionPatchBody,
): Promise<AdminAssessmentQuestion> {
  const json = await adminFetchJson<
    Envelope<{ question: AdminAssessmentQuestion }>
  >(`/admin/assessment-questions/${encodeURIComponent(questionId)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return json.data.question;
}

export async function deactivateAssessmentQuestion(
  questionId: string,
): Promise<AdminAssessmentQuestion> {
  const json = await adminFetchJson<
    Envelope<{ question: AdminAssessmentQuestion; softDeleted: boolean }>
  >(`/admin/assessment-questions/${encodeURIComponent(questionId)}`, {
    method: "DELETE",
  });
  return json.data.question;
}

export async function createChoice(
  questionId: string,
  body: AdminAssessmentChoiceCreateBody,
): Promise<AdminAssessmentChoice> {
  const json = await adminFetchJson<
    Envelope<{ choice: AdminAssessmentChoice }>
  >(
    `/admin/assessment-questions/${encodeURIComponent(questionId)}/choices`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    },
  );
  return json.data.choice;
}

export async function updateChoice(
  choiceId: string,
  body: AdminAssessmentChoicePatchBody,
): Promise<AdminAssessmentChoice> {
  const json = await adminFetchJson<
    Envelope<{ choice: AdminAssessmentChoice }>
  >(`/admin/assessment-choices/${encodeURIComponent(choiceId)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return json.data.choice;
}

export async function deleteChoice(choiceId: string): Promise<void> {
  await adminFetchJson<{ success: true }>(
    `/admin/assessment-choices/${encodeURIComponent(choiceId)}`,
    { method: "DELETE" },
  );
}

export type AdminAttemptStatus =
  | "IN_PROGRESS"
  | "SUBMITTED"
  | "PASSED"
  | "FAILED"
  | "EXPIRED"
  | "CANCELLED";

export type AdminAssessmentAttemptSummary = {
  id: string;
  assessmentId: string;
  courseId: string;
  lessonId: string | null;
  studentId: string;
  enrollmentId: string;
  attemptNumber: number;
  status: AdminAttemptStatus | string;
  startedAt: string;
  submittedAt: string | null;
  expiresAt: string | null;
  gradedAt: string | null;
  score: number | null;
  passed: boolean | null;
  student: {
    id: string;
    fullName: string;
    email: string;
  } | null;
};

export type AdminAssessmentAttemptsList = {
  assessmentId: string;
  page: number;
  pageSize: number;
  total: number;
  items: AdminAssessmentAttemptSummary[];
};

export type AdminAssessmentAttemptsQueryInput = {
  studentId?: string;
  status?: AdminAttemptStatus | "";
  passed?: "true" | "false" | "";
  dateFrom?: string;
  dateTo?: string;
  page?: number;
  limit?: number;
};

export type AdminAttemptAnswerDetail = {
  questionId: string;
  selectedChoiceIds: string[];
  isCorrect: boolean | null;
  pointsAwarded: number | null;
  correctChoiceIds: string[];
  explanation: string | null;
};

export type AdminAssessmentAttemptDetail = {
  attempt: AdminAssessmentAttemptSummary;
  assessment: AdminAssessmentRecord;
  student: { id: string; fullName: string; email: string };
  questions: AdminAssessmentQuestion[];
  answers: AdminAttemptAnswerDetail[];
};

export type AdminOverrideAction =
  | "MARK_PASSED"
  | "MARK_FAILED"
  | "GRANT_EXTRA_ATTEMPT"
  | "CANCEL_ATTEMPT"
  | "MARK_COURSE_COMPLETED";

export type AdminOverrideResult = {
  attempt: AdminAssessmentAttemptSummary;
  action: AdminOverrideAction;
  reason: string;
  enrollmentUpdated: Record<string, unknown> | null;
};

function buildAttemptsQuery(
  query: AdminAssessmentAttemptsQueryInput,
): string {
  const params = new URLSearchParams();
  if (query.studentId?.trim()) params.set("studentId", query.studentId.trim());
  if (query.status) params.set("status", query.status);
  if (query.passed) params.set("passed", query.passed);
  if (query.dateFrom) params.set("dateFrom", query.dateFrom);
  if (query.dateTo) params.set("dateTo", query.dateTo);
  if (query.page != null) params.set("page", String(query.page));
  if (query.limit != null) params.set("limit", String(query.limit));
  const qs = params.toString();
  return qs ? `?${qs}` : "";
}

export async function listAssessmentAttempts(
  assessmentId: string,
  query: AdminAssessmentAttemptsQueryInput = {},
): Promise<AdminAssessmentAttemptsList> {
  const json = await adminFetchJson<Envelope<AdminAssessmentAttemptsList>>(
    `/admin/assessments/${encodeURIComponent(assessmentId)}/attempts${buildAttemptsQuery(query)}`,
  );
  return json.data;
}

export async function getAssessmentAttemptDetail(
  attemptId: string,
): Promise<AdminAssessmentAttemptDetail> {
  const json = await adminFetchJson<Envelope<AdminAssessmentAttemptDetail>>(
    `/admin/assessment-attempts/${encodeURIComponent(attemptId)}`,
  );
  return json.data;
}

export async function overrideAssessmentAttempt(
  attemptId: string,
  body: { action: AdminOverrideAction; reason: string; note?: string },
): Promise<AdminOverrideResult> {
  const json = await adminFetchJson<Envelope<AdminOverrideResult>>(
    `/admin/assessment-attempts/${encodeURIComponent(attemptId)}/override`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    },
  );
  return json.data;
}

export type AdminGeminiAssessmentSettings = {
  enabled: boolean;
  emergencyDisabled: boolean;
  defaultMaxEvaluationsPerStudent: number;
  dailyBudgetUsd: number | null;
  monthlyBudgetUsd: number | null;
  inputPricePer1MTokensUsd: number;
  outputPricePer1MTokensUsd: number;
  disclosureAcceptedRequired: boolean;
};

export async function getGeminiAssessmentSettings(): Promise<AdminGeminiAssessmentSettings> {
  const json = await adminFetchJson<Envelope<AdminGeminiAssessmentSettings>>(
    "/admin/gemini-assessment-settings",
  );
  return json.data;
}

export async function updateGeminiAssessmentSettings(
  patch: Partial<AdminGeminiAssessmentSettings>,
): Promise<AdminGeminiAssessmentSettings> {
  const json = await adminFetchJson<Envelope<AdminGeminiAssessmentSettings>>(
    "/admin/gemini-assessment-settings",
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    },
  );
  return json.data;
}

export { AdminApiError };
