import { adminFetchJson } from "@/lib/courses-client-api";

const B = "/admin/learning";
type Env<T> = { success: true; data: T };
const get = async <T,>(p: string) => (await adminFetchJson<Env<T>>(`${B}${p}`)).data;
const send = async <T,>(method: string, p: string, body?: unknown) =>
  (
    await adminFetchJson<Env<T>>(`${B}${p}`, {
      method,
      headers: { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  ).data;

export type Interval = { start: number; end: number };

export type StudentSearchItem = {
  id: string;
  fullName: string;
  email: string;
  phone: string | null;
  status: string;
  createdAt: string;
  lastLoginAt: string | null;
  enrollmentsCount: number;
  lastActivityAt: string | null;
};

export type CourseOverview = {
  enrollmentId: string;
  course: { id: string; title: string; slug: string; status: string };
  enrollmentStatus: string;
  enrolledAt: string;
  completedAt: string | null;
  academicProgressPercent: number;
  lessonsTotal: number;
  lessonsCompleted: number;
  lessonsAdminCompleted: number;
  lessonsOpened: number;
  lessonsWithPlayback: number;
  observedPlaybackSeconds: number;
  activePlaybackSeconds: number;
  uniqueCoveredSeconds: number;
  videoCoveragePercent: number | null;
  quizzes: { attempted: number; passed: number };
  finalAssessment: { attempts: number; passedAt: string | null };
  assignments: { submitted: number; passed: number };
  qualification: { status: string; missingRequired: number; failedRequired: number };
  certificate: null | { id: string; certificateNumber: string; status: string; issuedAt: string; revokedAt: string | null };
  lastActivityAt: string | null;
};

export type StudentOverview = {
  student: { id: string; fullName: string; email: string; phone: string | null; status: string; createdAt: string; lastLoginAt: string | null };
  telemetryEpoch: string | null;
  totals: {
    enrolledCourses: number;
    completedCourses: number;
    inProgressCourses: number;
    observedPlaybackSeconds: number;
    uniqueCoveredSeconds: number;
    quizzesAttempted: number;
    quizzesPassed: number;
    assignmentsSubmitted: number;
    assignmentsPassed: number;
    certificates: number;
    lastActivityAt: string | null;
  };
  courses: CourseOverview[];
};

export type LessonDetail = {
  lessonId: string;
  title: string;
  sectionTitle: string | null;
  durationSeconds: number | null;
  trackingState: "TRACKED" | "HISTORICAL_UNAVAILABLE" | "NO_VIDEO" | "NO_TELEMETRY";
  completion: null | { isCompleted: boolean; completedAt: string | null; adminCompleted: boolean; adminCompletedBy: string | null };
  firstOpenedAt: string | null;
  playback: {
    uniqueCoveredSeconds: number;
    coveragePercent: number;
    observedPlaybackSeconds: number;
    replaySeconds: number;
    activePlaybackSeconds: number;
    hiddenPlaybackSeconds: number;
    sessionsCount: number;
    seeksForward: number;
    seeksBackward: number;
    maxPlaybackRate: number | null;
    suspiciousSegments: number;
    covered: Interval[];
    unobserved: Interval[];
    replayed: Interval[];
    firstActivityAt: string | null;
    lastActivityAt: string | null;
    segments: { sessionId: string; start: number; end: number; rate: number; hidden: boolean; suspicious: boolean; at: string }[];
  };
  quizzes: { status: string; score: number | null; passed: boolean | null; submittedAt: string | null }[];
  assignments: { id: string; title: string; attempts: number; best: number | null; latest: null | { attemptNo: number; status: string; finalScore: number | null; createdAt: string } }[];
};

export type Qualification = {
  status: string;
  derivedStatus: string;
  policy: null | { enabled: boolean; requireAllRequiredTasks: boolean; requireLessonQuizzesPassed: boolean; requireFinalAssessment: boolean; minAverageScore: number | null };
  tasks: { assignmentId: string; title: string; lessonTitle: string; isRequired: boolean; attempts: number; bestScore: number | null; latestScore: number | null; latestStatus: string | null; passed: boolean }[];
  missingRequired: string[];
  failedRequired: string[];
  quizzes: { total: number; passed: number; satisfied: boolean };
  finalAssessment: { required: boolean; passed: boolean };
  averageBestScore: number | null;
  skillBreakdown: { key: string; title: string; percent: number }[];
  latestDecision: null | { status: string; reason: string; reviewerId: string; createdAt: string };
};

export type CourseDetail = {
  enrollment: { id: string; status: string; createdAt: string; progressPercent: number; course: { id: string; title: string } };
  telemetryEpoch: string | null;
  qualification: Qualification;
  lessons: LessonDetail[];
};

export type TimelineItem = {
  id: string;
  at: string;
  type: string;
  source: "BROWSER" | "SERVER" | "ADMIN" | "RECORD";
  courseId: string | null;
  lessonId: string | null;
  detail: Record<string, unknown>;
};

export const trackingApi = {
  search: (q: URLSearchParams) => get<{ total: number; page: number; pageSize: number; items: StudentSearchItem[] }>(`/students?${q}`),
  overview: (id: string) => get<StudentOverview>(`/students/${id}/overview`),
  courseDetail: (id: string, courseId: string) => get<CourseDetail>(`/students/${id}/courses/${courseId}`),
  timeline: (id: string, q: URLSearchParams) => get<{ items: TimelineItem[]; nextBefore: string | null }>(`/students/${id}/timeline?${q}`),
  logAccess: (id: string, kind: "print" | "view", courseId?: string | null) => send(`POST`, `/students/${id}/report-access`, { kind, courseId: courseId ?? null }),
  csvUrl: (id: string, q: URLSearchParams) => `/api/v1${B}/students/${id}/report.csv?${q}`,
  pdfUrl: (id: string, courseId?: string | null) => `/api/v1${B}/students/${id}/report.pdf${courseId ? `?courseId=${encodeURIComponent(courseId)}` : ""}`,
  decide: (id: string, courseId: string, body: { status: string; reason: string }) => send<Qualification>("POST", `/students/${id}/courses/${courseId}/qualification-decision`, body),
};

/* ───── Practical assignments ───── */

export type RubricCriterion = { key: string; title: string; description: string; satisfactory: string; maxPoints: number };
export type ReadinessItem = { key: string; label: string; ok: boolean; detail?: string };
export type AdminAssignment = {
  id: string;
  courseId: string;
  lessonId: string;
  lessonTitle: string;
  title: string;
  instructions: string;
  status: "DRAFT" | "PUBLISHED" | "ARCHIVED";
  isRequired: boolean;
  aiEnabled: boolean;
  passThreshold: number;
  allowedFormats: ("pdf" | "docx" | "txt")[];
  maxFileBytes: number;
  maxAttempts: number | null;
  allowTextResponse: boolean;
  qualificationRelevant: boolean;
  modelAnswerText: string | null;
  evaluatorNotes: string | null;
  sortOrder: number;
  publishedVersionId: string | null;
  submissionsCount: number;
  criteria: RubricCriterion[];
  resources: { id: string; kind: "STUDENT_TASK" | "MODEL_ANSWER"; fileName: string; mimeType: string; size: number; createdAt: string; hasExtractedText: boolean }[];
  readiness: { ready: boolean; items: ReadinessItem[] };
  updatedAt: string;
};

export type PreviewResult = {
  isMock: boolean;
  provider: string;
  model: string;
  totalScore: number;
  lostPoints: number;
  passed: boolean;
  needsManualReview: boolean;
  criteria: { key: string; title: string; maxPoints: number; earnedPoints: number; lostPoints: number; feedback: string; lostPointsReason: string }[];
  strengths: string[];
  issues: string[];
  missingRequirements: string[];
  improvementSuggestions: string[];
  overallFeedback: string;
};

export type AdminSubmission = {
  id: string;
  attemptNo: number;
  status: string;
  finalScore: number | null;
  createdAt: string;
  fileName: string | null;
  student: { id: string; fullName: string; email: string };
  assignment: { id: string; title: string; passThreshold: number };
  version: number;
  job: null | { status: string; attempts: number; lastError: string | null; runAfter: string };
  evaluations: { id: string; provider: string; model: string; isMock: boolean; totalScore: number; passed: boolean; needsManualReview: boolean; createdAt: string; result: PreviewResult; durationMs: number | null }[];
  reviews: { id: string; reviewerId: string; previousScore: number | null; newScore: number; newStatus: string; reason: string; createdAt: string }[];
};

export type AiActivation = {
  enabled: boolean;
  attestations: { dataProcessingTermsConfirmed: boolean; ageAndRegionConfirmed: boolean; spendingAuthorized: boolean };
  monthlyBudgetUsd: number | null;
  note: string | null;
  updatedBy: string | null;
  updatedAt: string | null;
};

export type AcademicReviewCourse = {
  course: { id: string; title: string; slug: string; status: string };
  qualificationEnabled: boolean;
  total: number;
  approved: number;
  ready: number;
  published: number;
  required: number;
  assignments: {
    id: string;
    title: string;
    lessonId: string;
    lessonTitle: string;
    status: "DRAFT" | "PUBLISHED" | "ARCHIVED";
    isRequired: boolean;
    aiEnabled: boolean;
    rubricTotal: number;
    criteriaCount: number;
    hasTaskFile: boolean;
    hasModelAnswer: boolean;
    needsAcademicApproval: boolean;
    ready: boolean;
    missing: string[];
  }[];
};

export const practicalApi = {
  templates: () => get<Record<string, { label: string; criteria: RubricCriterion[] }>>(`/rubric-templates`),
  list: (courseId: string) => get<{ items: AdminAssignment[] }>(`/courses/${courseId}/practical-assignments`),
  get: (id: string) => get<AdminAssignment>(`/practical-assignments/${id}`),
  create: (courseId: string, body: Partial<AdminAssignment>) => send<AdminAssignment>("POST", `/courses/${courseId}/practical-assignments`, body),
  update: (id: string, body: Partial<AdminAssignment>) => send<AdminAssignment>("PATCH", `/practical-assignments/${id}`, body),
  rubric: (id: string, criteria: RubricCriterion[]) => send<AdminAssignment>("PUT", `/practical-assignments/${id}/rubric`, { criteria }),
  upload: (id: string, kind: "STUDENT_TASK" | "MODEL_ANSWER", fileName: string, dataUrl: string) => send<AdminAssignment>("POST", `/practical-assignments/${id}/files/${kind}`, { fileName, dataUrl }),
  removeFile: (id: string, resourceId: string) => send<AdminAssignment>("DELETE", `/practical-assignments/${id}/files/${resourceId}`),
  fileUrl: (id: string, resourceId: string) => `/api/v1${B}/practical-assignments/${id}/files/${resourceId}`,
  publish: (id: string) => send<AdminAssignment>("POST", `/practical-assignments/${id}/publish`),
  setStatus: (id: string, status: "DRAFT" | "ARCHIVED") => send<AdminAssignment>("POST", `/practical-assignments/${id}/status`, { status }),
  preview: (id: string, sampleText: string) => send<PreviewResult>("POST", `/practical-assignments/${id}/preview`, { sampleText }),
  submissions: (q: URLSearchParams) => get<{ total: number; page: number; pageSize: number; items: AdminSubmission[] }>(`/practical-submissions?${q}`),
  submissionFileUrl: (id: string) => `/api/v1${B}/practical-submissions/${id}/file`,
  review: (id: string, newScore: number, reason: string) => send("POST", `/practical-submissions/${id}/review`, { newScore, reason }),
  requeue: (id: string) => send("POST", `/practical-submissions/${id}/requeue`),
  ops: () =>
    get<{
      aiConfigured: boolean;
      provider: string | null;
      jobs: Record<string, number>;
      last30Days: { evaluations: number; inputTokens: number; outputTokens: number; estimatedCostUsd: number; avgDurationMs: number };
      dailyLimit: number;
      billingStatus?: "verified_free" | "verified_budget" | "unverified";
      billingSource?: "env" | "admin" | "none";
      monthlyBudgetUsd?: number;
    }>(`/evaluation-ops`),
  academicReview: () => get<{ courses: AcademicReviewCourse[] }>(`/academic-review`),
  approveAcademic: (id: string) => send<AdminAssignment>("POST", `/practical-assignments/${id}/academic-approval`),
  activation: () => get<AiActivation & { active: boolean; envCeilingUsd: number | null; model: string | null }>(`/ai-grading-activation`),
  setActivation: (body: Pick<AiActivation, "enabled" | "attestations" | "monthlyBudgetUsd" | "note">) => send<AiActivation>("PUT", `/ai-grading-activation`, body),
  readiness: (courseIds?: string[]) =>
    get<{ items: { course: { id: string; title: string; status: string; lessons: number }; qualificationEnabled: boolean; assignments: number; ready: number; published: number; awaitingModelAnswer: number; awaitingAcademicApproval?: number }[] }>(
      `/readiness${courseIds?.length ? `?courseIds=${courseIds.join(",")}` : ""}`,
    ),
  getPolicy: (courseId: string) => get<null | { enabled: boolean; requireAllRequiredTasks: boolean; requireLessonQuizzesPassed: boolean; requireFinalAssessment: boolean; minAverageScore: number | null; notes: string | null }>(`/courses/${courseId}/qualification-policy`),
  putPolicy: (courseId: string, body: unknown) => send("PUT", `/courses/${courseId}/qualification-policy`, body),
};

export function fmtDuration(sec: number | null | undefined): string {
  if (sec == null || !Number.isFinite(sec)) return "—";
  const s = Math.round(sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}` : `${m}:${String(r).padStart(2, "0")}`;
}

export const PLATFORM_TZ = "Asia/Amman";
export function fmtDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("ar", { timeZone: PLATFORM_TZ, dateStyle: "medium", timeStyle: "short" });
}

export function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(new Error("تعذّرت قراءة الملف."));
    r.readAsDataURL(file);
  });
}
