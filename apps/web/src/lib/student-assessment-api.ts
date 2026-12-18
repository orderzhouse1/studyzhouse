import type {
  AssessmentDeliveryModeInput,
  StudentAssessmentProgressResponse,
  StudentAssessmentUiStatus,
} from "@studyhouse/shared";

import {
  StudentApiError,
  studentFetchJson,
  studentFetchJsonCached,
} from "./student-client-api";

export const ASSESSMENT_SCHEMA_NOT_READY = "ASSESSMENT_SCHEMA_NOT_READY";

export const ASSESSMENT_UNAVAILABLE_STUDENT_MESSAGE =
  "نظام الاختبارات غير متاح حالياً.";

export const ASSESSMENT_START_PLACEHOLDER_TOAST =
  "تم فتح شاشة الاختبار.";

export const ASSESSMENT_TIMER_EXPIRED_MESSAGE =
  "انتهى وقت المحاولة. يرجى تحديث الصفحة لمعرفة حالة المحاولة.";

type Envelope<T> = { success: true; data: T };

export type StudentAssessmentChoicePublic = {
  id: string;
  choiceText: string;
  sortOrder: number;
};

export type StudentAssessmentQuestionPublic = {
  id: string;
  questionText: string;
  questionType: "MULTIPLE_CHOICE_SINGLE" | "TRUE_FALSE";
  points: number;
  sortOrder: number;
  choices: StudentAssessmentChoicePublic[];
};

export type StudentAssessmentAttemptAnswersMap = Record<string, string[]>;

export type StudentAssessmentAttemptPayload = {
  attemptId: string;
  assessmentId: string;
  scope: "LESSON_QUIZ" | "COURSE_FINAL";
  status: string;
  startedAt: string;
  expiresAt: string | null;
  remainingSeconds: number | null;
  attempt: StudentAssessmentAttemptSummary;
  assessment: StudentAssessmentSummary;
  questions: StudentAssessmentQuestionPublic[];
  answers: Array<{ questionId: string; selectedChoiceIds: string[] }>;
  correctAnswersHidden: true;
};

export type StudentAssessmentSubmitResult = {
  attemptId: string;
  assessmentId: string;
  scope: "LESSON_QUIZ" | "COURSE_FINAL";
  attempt: StudentAssessmentAttemptSummary;
  assessment: StudentAssessmentSummary;
  enrollmentCompleted: boolean;
  result:
    | {
        score: number;
        passed: boolean;
        status: string;
        pointsAwarded: number;
        pointsPossible: number;
        passingScore: number;
      }
    | {
        status: string;
        message: string;
      };
  answers: Array<{
    questionId: string;
    selectedChoiceIds: string[];
    isCorrect?: boolean;
    pointsAwarded?: number;
    correctChoiceIds?: string[];
  }>;
};

export type StudentAssignmentFileItem = {
  id: string | null;
  source?: "stored" | "legacy";
  originalFileName: string;
  label: string | null;
  size: number | null;
};

export type StudentAssessmentSubmissionUiStatus =
  | "not_submitted"
  | "submitted"
  | "under_review"
  | "reviewed"
  | "passed"
  | "failed";

export type StudentAssessmentProgressItem = NonNullable<
  StudentAssessmentProgressResponse["courseFinalAssessment"]
> & {
  inProgressAttemptId?: string | null;
  deliveryMode?: AssessmentDeliveryModeInput;
  hasAssignmentPdf?: boolean;
  selfEvaluationEnabled?: boolean;
  requiresStudentConfirmation?: boolean;
  assignmentInstructions?: string | null;
  geminiEvaluationEnabled?: boolean;
  geminiMaxEvaluationsPerStudent?: number;
  submissionStatus?: StudentAssessmentSubmissionUiStatus;
  hasSubmission?: boolean;
  submissionId?: string | null;
};

export type StudentAssessmentProgress =
  StudentAssessmentProgressResponse & {
    lessonAssessments: StudentAssessmentProgressItem[];
    courseFinalAssessment: StudentAssessmentProgressItem | null;
  };

export type StudentAssessmentAttemptSummary = {
  id: string;
  assessmentId: string;
  attemptNumber: number;
  status: string;
  startedAt: string;
  submittedAt: string | null;
  expiresAt: string | null;
  gradedAt: string | null;
  score: number | null;
  passed: boolean | null;
  remainingSeconds: number | null;
};

export type StudentAssessmentSummary = {
  id: string;
  courseId: string;
  lessonId: string | null;
  scope: "LESSON_QUIZ" | "COURSE_FINAL";
  title: string;
  description: string | null;
  deliveryMode?: AssessmentDeliveryModeInput;
  passingScore: number;
  maxAttempts: number;
  timeLimitMinutes: number | null;
  showResultImmediately: boolean;
  allowAnswerReview: boolean;
  blocksLessonCompletion: boolean;
  isRequiredForCourseProgress: boolean;
  isEnabled: boolean;
  hasAssignmentPdf?: boolean;
  selfEvaluationEnabled?: boolean;
  requiresStudentConfirmation?: boolean;
  assignmentInstructions?: string | null;
};

export type StudentAssessmentAuditorPrompt = {
  promptText: string | null;
  available: boolean;
};

export type StudentAssessmentDetail = {
  assessment: StudentAssessmentSummary | null;
  uiStatus: StudentAssessmentUiStatus;
  isLocked: boolean;
  lockReason: string | null;
  canStart: boolean;
  attemptsUsed: number;
  attemptsRemaining: number;
  bestScore: number | null;
  passed: boolean;
  inProgressAttemptId: string | null;
  latestAttempt: StudentAssessmentAttemptSummary | null;
  attempts: StudentAssessmentAttemptSummary[];
};

export type StudentAssessmentStartResult = {
  reused: boolean;
  attemptId: string;
  assessmentId: string;
  scope: "LESSON_QUIZ" | "COURSE_FINAL";
  status: string;
  startedAt: string;
  expiresAt: string | null;
  remainingSeconds: number | null;
};

export type StudentAssessmentResultReviewQuestion = {
  id: string;
  questionText: string;
  points: number;
  explanation: string | null;
  selectedChoiceIds: string[];
  isCorrect: boolean | null;
  pointsAwarded: number | null;
  correctChoiceIds?: string[];
  choices?: Array<{
    id: string;
    choiceText: string;
    sortOrder: number;
    isCorrect?: boolean;
  }>;
};

export type StudentAssessmentResult = {
  attemptId: string;
  assessmentId: string;
  score: number | null;
  passed: boolean | null;
  passingScore: number;
  attemptsUsed: number;
  attemptsRemaining: number;
  canRetry: boolean;
  showResultImmediately: boolean;
  allowAnswerReview: boolean;
  certificateEligible: boolean;
  resultPending: boolean;
  message?: string;
  attempt?: StudentAssessmentAttemptSummary;
  review: { questions: StudentAssessmentResultReviewQuestion[] } | null;
};

export function isAssessmentSchemaNotReadyError(err: unknown): boolean {
  return (
    err instanceof StudentApiError && err.code === ASSESSMENT_SCHEMA_NOT_READY
  );
}

export function studentMessageForAssessmentError(err: unknown): string {
  if (isAssessmentSchemaNotReadyError(err)) {
    return ASSESSMENT_UNAVAILABLE_STUDENT_MESSAGE;
  }
  if (err instanceof StudentApiError) return err.message;
  return "تعذّر تحميل بيانات الاختبارات.";
}

export async function fetchCourseAssessmentsProgress(
  courseId: string,
): Promise<StudentAssessmentProgress> {
  const json = await studentFetchJsonCached<
    Envelope<StudentAssessmentProgress>
  >(
    `/student/courses/${encodeURIComponent(courseId)}/assessments/progress`,
  );
  return json.data;
}

export function studentAssessmentPdfDownloadPath(
  assessmentId: string,
): string {
  return `/student/assessments/${encodeURIComponent(assessmentId)}/assignment-pdf/download`;
}

export function studentAssessmentFileDownloadPath(
  assessmentId: string,
  fileId: string,
): string {
  return `/student/assessments/${encodeURIComponent(assessmentId)}/assignment-files/${encodeURIComponent(fileId)}/download`;
}

export async function fetchAssessmentAuditorPrompt(): Promise<StudentAssessmentAuditorPrompt> {
  const json = await studentFetchJson<
    Envelope<StudentAssessmentAuditorPrompt>
  >("/student/assessment-auditor-prompt");
  return json.data;
}

export type StudentAssessmentSubmissionFileMeta = {
  fileName: string | null;
  mimeType: string | null;
  fileSize: number | null;
  provider: string | null;
  downloadPath: string;
};

export type StudentAssessmentSubmission = {
  id: string;
  assessmentId: string;
  courseId: string;
  lessonId: string | null;
  submittedAt: string;
  reviewStatus: string;
  uiStatus: StudentAssessmentSubmissionUiStatus;
  submissionText: string | null;
  aiEvaluationText: string | null;
  submissionFile: StudentAssessmentSubmissionFileMeta | null;
  aiEvaluationFile: StudentAssessmentSubmissionFileMeta | null;
  reviewerNotes: string | null;
  reviewedAt: string | null;
  canResubmit: boolean;
};

export type StudentAssessmentSubmissionUpsertBody = {
  submissionText?: string;
  submissionFileBase64?: string;
  submissionFileName?: string;
  aiEvaluationText?: string;
  aiEvaluationFileBase64?: string;
  aiEvaluationFileName?: string;
};

export async function getStudentAssessmentSubmission(
  assessmentId: string,
): Promise<{
  uiStatus: StudentAssessmentSubmissionUiStatus;
  submission: StudentAssessmentSubmission | null;
}> {
  const json = await studentFetchJson<
    Envelope<{
      uiStatus: StudentAssessmentSubmissionUiStatus;
      submission: StudentAssessmentSubmission | null;
    }>
  >(`/student/assessments/${encodeURIComponent(assessmentId)}/submission`);
  return json.data;
}

export async function upsertStudentAssessmentSubmission(
  assessmentId: string,
  body: StudentAssessmentSubmissionUpsertBody,
): Promise<{
  created: boolean;
  resubmitted: boolean;
  submission: StudentAssessmentSubmission;
  message: string;
}> {
  const json = await studentFetchJson<
    Envelope<{
      created: boolean;
      resubmitted: boolean;
      submission: StudentAssessmentSubmission;
      message: string;
    }>
  >(`/student/assessments/${encodeURIComponent(assessmentId)}/submission`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return json.data;
}

export function studentSubmissionFileDownloadUrl(downloadPath: string): string {
  return `/api/v1${downloadPath}`;
}

export async function fileToAssessmentSubmissionDataUrl(
  file: File,
): Promise<{ dataUrl: string; fileName: string }> {
  const buf = await file.arrayBuffer();
  const bytes = new Uint8Array(buf);
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  const base64 = btoa(binary);
  const mime = file.type || "application/octet-stream";
  return {
    dataUrl: `data:${mime};base64,${base64}`,
    fileName: file.name,
  };
}

export async function fetchLessonAssessmentDetail(
  lessonId: string,
): Promise<StudentAssessmentDetail> {
  const json = await studentFetchJson<Envelope<StudentAssessmentDetail>>(
    `/student/lessons/${encodeURIComponent(lessonId)}/assessment`,
  );
  return json.data;
}

export async function fetchCourseFinalAssessmentDetail(
  courseId: string,
): Promise<StudentAssessmentDetail> {
  const json = await studentFetchJson<Envelope<StudentAssessmentDetail>>(
    `/student/courses/${encodeURIComponent(courseId)}/final-assessment`,
  );
  return json.data;
}

export async function startAssessmentAttempt(
  assessmentId: string,
): Promise<StudentAssessmentStartResult> {
  const json = await studentFetchJson<Envelope<StudentAssessmentStartResult>>(
    `/student/assessments/${encodeURIComponent(assessmentId)}/start`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    },
  );
  return json.data;
}

export async function fetchAssessmentAttemptResult(
  attemptId: string,
): Promise<StudentAssessmentResult> {
  const json = await studentFetchJson<Envelope<StudentAssessmentResult>>(
    `/student/assessment-attempts/${encodeURIComponent(attemptId)}/result`,
  );
  return json.data;
}

export async function fetchAssessmentAttempt(
  attemptId: string,
): Promise<StudentAssessmentAttemptPayload> {
  const json = await studentFetchJson<
    Envelope<StudentAssessmentAttemptPayload>
  >(`/student/assessment-attempts/${encodeURIComponent(attemptId)}`);
  return json.data;
}

export async function submitAssessmentAttempt(
  attemptId: string,
  answers: Array<{ questionId: string; selectedChoiceIds: string[] }>,
): Promise<StudentAssessmentSubmitResult> {
  const json = await studentFetchJson<Envelope<StudentAssessmentSubmitResult>>(
    `/student/assessment-attempts/${encodeURIComponent(attemptId)}/submit`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ answers }),
    },
  );
  return json.data;
}

export type GeminiCapability = {
  enabled: boolean;
  remainingEvaluations: number;
  maxEvaluations: number;
  disclosure: string;
  legacyChatGptFallback: boolean;
};

export type StudentAiEvaluation = {
  id: string;
  assessmentId: string;
  submissionId: string | null;
  status: string;
  provider: string;
  model: string;
  score: number | null;
  maxScore: number | null;
  overrideScore: number | null;
  structuredResult: {
    score: number;
    maxScore: number;
    summary: string;
    strengths: string[];
    improvements: string[];
    rubricBreakdown: Array<{
      criterion: string;
      score?: number | null;
      maxScore?: number | null;
      comment?: string | null;
    }>;
    confidence: "low" | "medium" | "high";
    warnings: string[];
    readiness: string;
  } | null;
  renderedFeedback: string | null;
  answerVersionHash: string;
  processingTimeMs: number | null;
  errorCode: string | null;
  createdAt: string;
  completedAt: string | null;
  advisoryOnly: true;
};

export async function getStudentGeminiCapability(
  assessmentId: string,
): Promise<GeminiCapability> {
  const json = await studentFetchJson<Envelope<GeminiCapability>>(
    `/student/assessments/${encodeURIComponent(assessmentId)}/gemini-capability`,
  );
  return json.data;
}

export async function evaluateStudentAnswerWithGemini(
  assessmentId: string,
  body: {
    answerText?: string;
    answerFileBase64?: string;
    answerFileName?: string;
    idempotencyKey: string;
    followUpQuestion?: string;
  },
): Promise<{
  evaluation: StudentAiEvaluation;
  reused: boolean;
  message: string;
  remainingEvaluations?: number;
}> {
  const json = await studentFetchJson<
    Envelope<{
      evaluation: StudentAiEvaluation;
      reused: boolean;
      message: string;
      remainingEvaluations?: number;
    }>
  >(`/student/assessments/${encodeURIComponent(assessmentId)}/ai-evaluate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return json.data;
}

export async function submitWithGeminiEvaluation(
  assessmentId: string,
  body: {
    evaluationId: string;
    answerText?: string;
    answerFileBase64?: string;
    answerFileName?: string;
  },
): Promise<{
  created: boolean;
  resubmitted: boolean;
  submission: StudentAssessmentSubmission;
  message: string;
  evaluation: StudentAiEvaluation;
}> {
  const json = await studentFetchJson<
    Envelope<{
      created: boolean;
      resubmitted: boolean;
      submission: StudentAssessmentSubmission;
      message: string;
      evaluation: StudentAiEvaluation;
    }>
  >(`/student/assessments/${encodeURIComponent(assessmentId)}/ai-submit`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return json.data;
}

export { StudentApiError };
