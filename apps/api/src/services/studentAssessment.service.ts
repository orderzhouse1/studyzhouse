import {
  AssessmentAttemptStatus,
  AssessmentDeliveryMode,
  AssessmentQuestionType,
  AssessmentScope,
  CourseStatus,
  EnrollmentCompletionSource,
  EnrollmentStatus,
  LessonStatus,
  type Assessment,
  type AssessmentAttempt,
  type Prisma,
} from "@prisma/client";

import type {
  AssessmentSubmitAnswer,
  StudentAssessmentUiStatus,
} from "@studyhouse/shared";

import {
  loadAssignmentFileState,
  loadAssignmentFileStates,
  studentAssignmentFileViews,
  type AssignmentFileState,
} from "../lib/assessmentAssignmentFiles.js";
import { describeAssessmentAssignmentPdf } from "../lib/assessmentAssignmentPdfStorage.js";
import { AppError } from "../lib/AppError.js";
import { prisma } from "../lib/prisma.js";
import { ensureCertificateAfterCourseCompletion } from "./certificate.service.js";
import { assertStudentEnrollmentForPublishedCourse } from "./studentLearning.service.js";
import { isProfessionalCourse, professionalAttemptRules, professionalFinalLockReason, syncAutomaticQualificationSafe } from "./qualification.service.js";
import { attemptWindow, retryAtText } from "../lib/attemptWindow.js";
import { studentCourseWhere } from "../lib/qaPrivateCourses.js";

export type AssessmentChoicePublic = {
  id: string;
  choiceText: string;
  sortOrder: number;
};

export type AssessmentQuestionPublic = {
  id: string;
  questionText: string;
  questionType: AssessmentQuestionType;
  points: number;
  sortOrder: number;
  choices: AssessmentChoicePublic[];
};

export type AssessmentSummaryPublic = {
  id: string;
  courseId: string;
  lessonId: string | null;
  scope: AssessmentScope;
  deliveryMode: AssessmentDeliveryMode;
  title: string;
  description: string | null;
  passingScore: number;
  maxAttempts: number;
  timeLimitMinutes: number | null;
  showResultImmediately: boolean;
  allowAnswerReview: boolean;
  blocksLessonCompletion: boolean;
  isRequiredForCourseProgress: boolean;
  isEnabled: boolean;
  hasAssignmentPdf: boolean;
  hasAssignmentFiles?: boolean;
  assignmentFiles?: Array<{
    id: string | null;
    source: "stored" | "legacy";
    originalFileName: string;
    label: string | null;
    size: number | null;
  }>;
  selfEvaluationEnabled: boolean;
  requiresStudentConfirmation: boolean;
  assignmentInstructions: string | null;
  geminiEvaluationEnabled?: boolean;
  geminiMaxEvaluationsPerStudent?: number;
};

export type AttemptSummaryPublic = {
  id: string;
  assessmentId: string;
  attemptNumber: number;
  status: AssessmentAttemptStatus;
  startedAt: string;
  submittedAt: string | null;
  expiresAt: string | null;
  gradedAt: string | null;
  score: number | null;
  passed: boolean | null;
  remainingSeconds: number | null;
};

export type LessonAssessmentProgressItem = {
  lessonId: string | null;
  assessmentId: string;
  scope: AssessmentScope;
  deliveryMode: AssessmentDeliveryMode;
  title: string;
  isEnabled: boolean;
  isLocked: boolean;
  lockReason: string | null;
  attemptsUsed: number;
  attemptsRemaining: number;
  bestScore: number | null;
  passed: boolean;
  latestAttemptStatus: AssessmentAttemptStatus | null;
  uiStatus: StudentAssessmentUiStatus;
  blocksLessonCompletion?: boolean;
  isRequiredForCourseProgress?: boolean;
  inProgressAttemptId: string | null;
  hasAssignmentPdf?: boolean;
  hasAssignmentFiles?: boolean;
  assignmentFiles?: Array<{
    id: string | null;
    source: "stored" | "legacy";
    originalFileName: string;
    label: string | null;
    size: number | null;
  }>;
  selfEvaluationEnabled?: boolean;
  requiresStudentConfirmation?: boolean;
  assignmentInstructions?: string | null;
  geminiEvaluationEnabled?: boolean;
  geminiMaxEvaluationsPerStudent?: number;
  submissionStatus?:
    | "not_submitted"
    | "submitted"
    | "under_review"
    | "reviewed"
    | "passed"
    | "failed";
  hasSubmission?: boolean;
  submissionId?: string | null;
};

type QuestionWithChoices = {
  id: string;
  questionText: string;
  questionType: AssessmentQuestionType;
  points: number;
  sortOrder: number;
  isActive: boolean;
  explanation: string | null;
  choices: {
    id: string;
    choiceText: string;
    isCorrect: boolean;
    sortOrder: number;
  }[];
};

type AssessmentWithQuestions = Assessment & {
  questions: QuestionWithChoices[];
};

/** Detect missing Assessment tables / columns when migration is not applied. */
export function isAssessmentSchemaMissingError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const e = err as { code?: string; message?: string };
  if (e.code === "P2021" || e.code === "P2022") return true;
  const msg = e.message ?? "";
  return /does not exist|Assessment|relation .*assessment/i.test(msg);
}

export function throwIfSchemaNotReady(err: unknown): never {
  if (err instanceof AppError) throw err;
  if (isAssessmentSchemaMissingError(err)) {
    throw new AppError(
      "ASSESSMENT_SCHEMA_NOT_READY",
      "نظام التقييمات غير جاهز على قاعدة البيانات بعد. لم تُطبَّق الهجرة.",
      503,
    );
  }
  throw err;
}

export async function withAssessmentSchemaReady<T>(
  fn: () => Promise<T>,
): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    throwIfSchemaNotReady(err);
  }
}

export function remainingSecondsFromExpiresAt(
  expiresAt: Date | null,
  now: Date = new Date(),
): number | null {
  if (!expiresAt) return null;
  return Math.max(0, Math.floor((expiresAt.getTime() - now.getTime()) / 1000));
}

function mapAssessmentSummary(a: Assessment): AssessmentSummaryPublic {
  return {
    id: a.id,
    courseId: a.courseId,
    lessonId: a.lessonId,
    scope: a.scope,
    deliveryMode: a.deliveryMode,
    title: a.title,
    description: a.description,
    passingScore: a.passingScore,
    maxAttempts: a.maxAttempts,
    timeLimitMinutes: a.timeLimitMinutes,
    showResultImmediately: a.showResultImmediately,
    allowAnswerReview: a.allowAnswerReview,
    blocksLessonCompletion: a.blocksLessonCompletion,
    isRequiredForCourseProgress: a.isRequiredForCourseProgress,
    isEnabled: a.isEnabled,
    hasAssignmentPdf: describeAssessmentAssignmentPdf(a) === "available",
    selfEvaluationEnabled: a.selfEvaluationEnabled,
    requiresStudentConfirmation: a.requiresStudentConfirmation,
    assignmentInstructions: a.assignmentInstructions,
    geminiEvaluationEnabled: a.geminiEvaluationEnabled,
    geminiMaxEvaluationsPerStudent: a.geminiMaxEvaluationsPerStudent,
  };
}

function mapAttemptSummary(a: AssessmentAttempt): AttemptSummaryPublic {
  return {
    id: a.id,
    assessmentId: a.assessmentId,
    attemptNumber: a.attemptNumber,
    status: a.status,
    startedAt: a.startedAt.toISOString(),
    submittedAt: a.submittedAt?.toISOString() ?? null,
    expiresAt: a.expiresAt?.toISOString() ?? null,
    gradedAt: a.gradedAt?.toISOString() ?? null,
    score: a.score,
    passed: a.passed,
    remainingSeconds:
      a.status === AssessmentAttemptStatus.IN_PROGRESS
        ? remainingSecondsFromExpiresAt(a.expiresAt)
        : null,
  };
}

export function mapQuestionsPublic(
  questions: QuestionWithChoices[],
): AssessmentQuestionPublic[] {
  return questions
    .filter((q) => q.isActive)
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((q) => ({
      id: q.id,
      questionText: q.questionText,
      questionType: q.questionType,
      points: q.points,
      sortOrder: q.sortOrder,
      choices: q.choices
        .slice()
        .sort((a, b) => a.sortOrder - b.sortOrder)
        .map((c) => ({
          id: c.id,
          choiceText: c.choiceText,
          sortOrder: c.sortOrder,
        })),
    }));
}

export function isConsumingAttemptStatus(
  status: AssessmentAttemptStatus,
): boolean {
  return (
    status === AssessmentAttemptStatus.IN_PROGRESS ||
    status === AssessmentAttemptStatus.SUBMITTED ||
    status === AssessmentAttemptStatus.PASSED ||
    status === AssessmentAttemptStatus.FAILED ||
    status === AssessmentAttemptStatus.EXPIRED
  );
}

type AttemptRules = Awaited<ReturnType<typeof professionalAttemptRules>>;

/**
 * Professional track: the attempts that count now. Older evidence cycles and used-up blocks whose cooldown has
 * passed are left out (they stay in the history). Ordinary courses: every attempt counts, as before.
 */
export function countingAttempts<T extends Pick<AssessmentAttempt, "status" | "startedAt" | "submittedAt" | "expiresAt">>(
  attempts: T[],
  maxAttempts: number,
  rules: AttemptRules,
): { attempts: T[]; retryAt: Date | null } {
  if (!rules) return { attempts, retryAt: null };
  const current = attempts.filter((a) => !rules.since || a.startedAt > rules.since);
  const consuming = current.filter((a) => isConsumingAttemptStatus(a.status));
  if (consuming.some((a) => a.status === AssessmentAttemptStatus.PASSED || a.status === AssessmentAttemptStatus.IN_PROGRESS)) {
    return { attempts: current, retryAt: null };
  }
  const w = attemptWindow(consuming.map((a) => a.submittedAt ?? a.expiresAt ?? a.startedAt), maxAttempts, rules.cooldownHours);
  return { attempts: w.usedInBlock ? consuming.slice(-w.usedInBlock) : [], retryAt: w.retryAt };
}

export function gradeObjectiveQuestion(input: {
  questionType: AssessmentQuestionType;
  points: number;
  correctChoiceIds: string[];
  selectedChoiceIds: string[];
}): { isCorrect: boolean; pointsAwarded: number } {
  const selected = [...new Set(input.selectedChoiceIds)].sort();
  const correct = [...new Set(input.correctChoiceIds)].sort();

  if (
    input.questionType !== AssessmentQuestionType.MULTIPLE_CHOICE_SINGLE &&
    input.questionType !== AssessmentQuestionType.TRUE_FALSE
  ) {
    return { isCorrect: false, pointsAwarded: 0 };
  }

  if (selected.length !== 1 || correct.length !== 1) {
    return { isCorrect: false, pointsAwarded: 0 };
  }

  const isCorrect = selected[0] === correct[0];
  return {
    isCorrect,
    pointsAwarded: isCorrect ? input.points : 0,
  };
}

export function computeScorePercent(
  pointsAwarded: number,
  pointsPossible: number,
): number {
  if (pointsPossible <= 0) return 0;
  return Math.min(100, Math.round((pointsAwarded / pointsPossible) * 100));
}

export function resolveAttemptUiStatus(input: {
  isEnabled: boolean;
  hasAssessment: boolean;
  locked: boolean;
  lockReason: string | null;
  attempts: Array<{
    id: string;
    status: AssessmentAttemptStatus;
    score: number | null;
  }>;
  maxAttempts: number;
}): {
  uiStatus: StudentAssessmentUiStatus;
  lockReason: string | null;
  attemptsUsed: number;
  attemptsRemaining: number;
  bestScore: number | null;
  inProgressAttemptId: string | null;
} {
  if (!input.hasAssessment) {
    return {
      uiStatus: "not_configured",
      lockReason: null,
      attemptsUsed: 0,
      attemptsRemaining: 0,
      bestScore: null,
      inProgressAttemptId: null,
    };
  }

  if (!input.isEnabled) {
    return {
      uiStatus: "disabled",
      lockReason: "التقييم غير مفعّل حالياً.",
      attemptsUsed: 0,
      attemptsRemaining: 0,
      bestScore: null,
      inProgressAttemptId: null,
    };
  }

  const consuming = input.attempts.filter((a) =>
    isConsumingAttemptStatus(a.status),
  );
  const attemptsUsed = consuming.length;
  const attemptsRemaining = Math.max(0, input.maxAttempts - attemptsUsed);
  const scores = input.attempts
    .map((a) => a.score)
    .filter((s): s is number => typeof s === "number");
  const bestScore = scores.length > 0 ? Math.max(...scores) : null;
  const inProgress = input.attempts.find(
    (a) => a.status === AssessmentAttemptStatus.IN_PROGRESS,
  );

  if (inProgress) {
    return {
      uiStatus: "in_progress",
      lockReason: null,
      attemptsUsed,
      attemptsRemaining,
      bestScore,
      inProgressAttemptId: inProgress.id,
    };
  }

  if (input.attempts.some((a) => a.status === AssessmentAttemptStatus.PASSED)) {
    return {
      uiStatus: "passed",
      lockReason: null,
      attemptsUsed,
      attemptsRemaining,
      bestScore,
      inProgressAttemptId: null,
    };
  }

  if (attemptsRemaining <= 0) {
    return {
      uiStatus: "exhausted_attempts",
      lockReason: "استنفدت جميع المحاولات المتاحة.",
      attemptsUsed,
      attemptsRemaining: 0,
      bestScore,
      inProgressAttemptId: null,
    };
  }

  if (input.locked) {
    return {
      uiStatus: "locked",
      lockReason: input.lockReason,
      attemptsUsed,
      attemptsRemaining,
      bestScore,
      inProgressAttemptId: null,
    };
  }

  if (
    input.attempts.some((a) => a.status === AssessmentAttemptStatus.FAILED)
  ) {
    return {
      uiStatus: "failed",
      lockReason: null,
      attemptsUsed,
      attemptsRemaining,
      bestScore,
      inProgressAttemptId: null,
    };
  }

  return {
    uiStatus: "available",
    lockReason: null,
    attemptsUsed,
    attemptsRemaining,
    bestScore,
    inProgressAttemptId: null,
  };
}

async function loadEnrollmentForAssessment(
  studentId: string,
  courseId: string,
): Promise<{
  enrollment: Awaited<
    ReturnType<typeof assertStudentEnrollmentForPublishedCourse>
  >["enrollment"];
  course: Awaited<
    ReturnType<typeof assertStudentEnrollmentForPublishedCourse>
  >["course"];
}> {
  // Prefer shared published-course check for ACTIVE; fall back to COMPLETED
  // so students can still view results after COURSE_FINAL pass.
  try {
    return await assertStudentEnrollmentForPublishedCourse(studentId, courseId);
  } catch (err) {
    if (!(err instanceof AppError) || err.code !== "FORBIDDEN") {
      throw err;
    }
  }

  const course = await prisma.course.findFirst({
    where: { id: courseId, ...studentCourseWhere() },
  });
  if (!course) {
    throw new AppError("NOT_FOUND", "الكورس غير متاح أو غير منشور.", 404);
  }

  const enrollment = await prisma.enrollment.findFirst({
    where: {
      studentId,
      courseId,
      status: EnrollmentStatus.COMPLETED,
    },
  });
  if (!enrollment) {
    throw new AppError("FORBIDDEN", "أنت غير مسجّل في هذا الكورس.", 403);
  }

  return { enrollment, course };
}

async function loadActiveEnrollment(studentId: string, courseId: string) {
  return loadEnrollmentForAssessment(studentId, courseId);
}

async function expireAttemptIfNeeded(
  attempt: AssessmentAttempt,
): Promise<AssessmentAttempt> {
  if (
    attempt.status !== AssessmentAttemptStatus.IN_PROGRESS ||
    !attempt.expiresAt ||
    attempt.expiresAt.getTime() > Date.now()
  ) {
    return attempt;
  }

  try {
    return await prisma.assessmentAttempt.update({
      where: { id: attempt.id },
      data: {
        status: AssessmentAttemptStatus.EXPIRED,
        gradedAt: new Date(),
        passed: false,
        score: attempt.score ?? 0,
      },
    });
  } catch (err) {
    throwIfSchemaNotReady(err);
  }
}

async function requiredLessonsStats(
  enrollmentId: string,
  courseId: string,
): Promise<{
  requiredTotal: number;
  requiredCompleted: number;
  publishedTotal: number;
  publishedCompleted: number;
  completeRequired: boolean;
  allPublishedCompleted: boolean;
}> {
  const [requiredLessons, publishedLessons, progress] = await Promise.all([
    prisma.lesson.findMany({
      where: {
        courseId,
        status: LessonStatus.PUBLISHED,
        isRequired: true,
      },
      select: { id: true },
    }),
    prisma.lesson.findMany({
      where: { courseId, status: LessonStatus.PUBLISHED },
      select: { id: true },
    }),
    prisma.lessonProgress.findMany({
      where: { enrollmentId, isCompleted: true },
      select: { lessonId: true },
    }),
  ]);

  const completedSet = new Set(progress.map((p) => p.lessonId));
  const requiredCompleted = requiredLessons.filter((l) =>
    completedSet.has(l.id),
  ).length;
  const publishedCompleted = publishedLessons.filter((l) =>
    completedSet.has(l.id),
  ).length;

  return {
    requiredTotal: requiredLessons.length,
    requiredCompleted,
    publishedTotal: publishedLessons.length,
    publishedCompleted,
    completeRequired:
      requiredLessons.length === 0 ||
      requiredCompleted >= requiredLessons.length,
    allPublishedCompleted:
      publishedLessons.length > 0 &&
      publishedCompleted >= publishedLessons.length,
  };
}

async function requiredLessonQuizzesPassed(
  studentId: string,
  courseId: string,
): Promise<{ complete: boolean; missingCount: number; missingIds: string[] }> {
  const quizzes = await prisma.assessment.findMany({
    where: {
      courseId,
      scope: AssessmentScope.LESSON_QUIZ,
      deliveryMode: AssessmentDeliveryMode.QUIZ,
      isEnabled: true,
      isRequiredForCourseProgress: true,
    },
    select: { id: true, lessonId: true },
  });

  if (quizzes.length === 0) {
    return { complete: true, missingCount: 0, missingIds: [] };
  }

  const lessonIds = quizzes
    .map((q) => q.lessonId)
    .filter((id): id is string => Boolean(id));
  const lessons =
    lessonIds.length > 0
      ? await prisma.lesson.findMany({
          where: { id: { in: lessonIds } },
          select: { id: true, isRequired: true, status: true },
        })
      : [];
  const lessonById = new Map(lessons.map((l) => [l.id, l]));

  const applicable = quizzes.filter((q) => {
    if (!q.lessonId) return true;
    const lesson = lessonById.get(q.lessonId);
    if (!lesson) return false;
    return lesson.status === LessonStatus.PUBLISHED && lesson.isRequired;
  });

  if (applicable.length === 0) {
    return { complete: true, missingCount: 0, missingIds: [] };
  }

  const passed = await prisma.assessmentAttempt.findMany({
    where: {
      studentId,
      assessmentId: { in: applicable.map((q) => q.id) },
      status: AssessmentAttemptStatus.PASSED,
    },
    select: { assessmentId: true },
  });
  const passedSet = new Set(passed.map((p) => p.assessmentId));
  const missingIds = applicable
    .filter((q) => !passedSet.has(q.id))
    .map((q) => q.id);
  return {
    complete: missingIds.length === 0,
    missingCount: missingIds.length,
    missingIds,
  };
}

export async function evaluateCourseFinalLock(
  studentId: string,
  enrollmentId: string,
  courseId: string,
): Promise<{ locked: boolean; lockReason: string | null }> {
  // Professional track: every preceding requirement applies and no administrative exception unlocks the final.
  if (await isProfessionalCourse(courseId)) {
    const reason = await professionalFinalLockReason(studentId, courseId);
    if (reason) return { locked: true, lockReason: reason };
    return { locked: false, lockReason: null };
  }

  // Narrow Super Admin override: unlock final gating only (no fabricated progress).
  const enrollment = await prisma.enrollment.findUnique({
    where: { id: enrollmentId },
    select: {
      studentId: true,
      courseId: true,
      status: true,
      finalAssessmentAccessOverrideAt: true,
    },
  });
  if (
    enrollment &&
    enrollment.studentId === studentId &&
    enrollment.courseId === courseId &&
    enrollment.status === EnrollmentStatus.ACTIVE &&
    enrollment.finalAssessmentAccessOverrideAt
  ) {
    return { locked: false, lockReason: null };
  }

  const lessons = await requiredLessonsStats(enrollmentId, courseId);
  if (!lessons.completeRequired) {
    return {
      locked: true,
      lockReason: `أكمل جميع الدروس المطلوبة أولاً (متبقي ${
        lessons.requiredTotal - lessons.requiredCompleted
      }).`,
    };
  }

  const quizzes = await requiredLessonQuizzesPassed(studentId, courseId);
  if (!quizzes.complete) {
    return {
      locked: true,
      lockReason: `اجتز اختبارات الدروس المطلوبة أولاً (متبقي ${quizzes.missingCount}).`,
    };
  }

  return { locked: false, lockReason: null };
}

function assignmentAvailability(
  assessment: Assessment,
  fileState?: AssignmentFileState,
) {
  const state = fileState ?? { active: [], hasAnyRows: false };
  const files = studentAssignmentFileViews(
    assessment,
    state.active,
    state.hasAnyRows,
  );
  return {
    hasAssignmentPdf: files.length > 0,
    hasAssignmentFiles: files.length > 0,
    assignmentFiles: files.map((file) => ({
      id: file.id,
      source: file.source,
      originalFileName: file.originalFileName,
      label: file.label,
      size: file.size,
    })),
  };
}

function toProgressItem(
  assessment: Assessment,
  attempts: AssessmentAttempt[],
  lock: { locked: boolean; lockReason: string | null },
  submission?: {
    submissionId: string;
    uiStatus:
      | "not_submitted"
      | "submitted"
      | "under_review"
      | "reviewed"
      | "passed"
      | "failed";
  } | null,
  fileState?: AssignmentFileState,
  rules: AttemptRules = null,
): LessonAssessmentProgressItem {
  const window = countingAttempts(
    attempts.slice().sort((a, b) => a.attemptNumber - b.attemptNumber),
    assessment.maxAttempts,
    rules,
  );
  const sorted = window.attempts
    .slice()
    .sort((a, b) => a.attemptNumber - b.attemptNumber);
  const resolved = resolveAttemptUiStatus({
    isEnabled: assessment.isEnabled,
    hasAssessment: true,
    locked: lock.locked,
    lockReason: lock.lockReason,
    attempts: sorted.map((a) => ({
      id: a.id,
      status: a.status,
      score: a.score,
    })),
    maxAttempts: assessment.maxAttempts,
  });
  if (window.retryAt && resolved.uiStatus === "exhausted_attempts") resolved.lockReason = retryAtText(window.retryAt);
  const latest = sorted[sorted.length - 1] ?? null;
  const passed = sorted.some(
    (a) => a.status === AssessmentAttemptStatus.PASSED,
  );

  return {
    lessonId: assessment.lessonId,
    assessmentId: assessment.id,
    scope: assessment.scope,
    deliveryMode: assessment.deliveryMode,
    title: assessment.title,
    isEnabled: assessment.isEnabled,
    isLocked: resolved.uiStatus === "locked",
    lockReason: resolved.lockReason,
    attemptsUsed: resolved.attemptsUsed,
    attemptsRemaining: resolved.attemptsRemaining,
    bestScore: resolved.bestScore,
    passed,
    latestAttemptStatus: latest?.status ?? null,
    uiStatus: resolved.uiStatus,
    blocksLessonCompletion: assessment.blocksLessonCompletion,
    isRequiredForCourseProgress: assessment.isRequiredForCourseProgress,
    inProgressAttemptId: resolved.inProgressAttemptId,
    ...assignmentAvailability(assessment, fileState),
    selfEvaluationEnabled: assessment.selfEvaluationEnabled,
    requiresStudentConfirmation: assessment.requiresStudentConfirmation,
    assignmentInstructions: assessment.assignmentInstructions,
    geminiEvaluationEnabled: assessment.geminiEvaluationEnabled,
    geminiMaxEvaluationsPerStudent: assessment.geminiMaxEvaluationsPerStudent,
    submissionStatus: submission?.uiStatus ?? "not_submitted",
    hasSubmission: Boolean(submission),
    submissionId: submission?.submissionId ?? null,
  };
}

const assessmentIncludeQuestions = {
  questions: {
    where: { isActive: true },
    orderBy: { sortOrder: "asc" as const },
    include: {
      choices: { orderBy: { sortOrder: "asc" as const } },
    },
  },
} satisfies Prisma.AssessmentInclude;

export async function getCourseAssessmentsProgress(
  studentId: string,
  courseId: string,
) {
  return withAssessmentSchemaReady(async () => {
    const { enrollment } = await loadActiveEnrollment(studentId, courseId);
    const lessonStats = await requiredLessonsStats(enrollment.id, courseId);

    const assessments = await prisma.assessment.findMany({
      where: { courseId },
      orderBy: [{ scope: "asc" }, { createdAt: "asc" }],
    });

    const attempts =
      assessments.length === 0
        ? []
        : await prisma.assessmentAttempt.findMany({
            where: {
              studentId,
              courseId,
              assessmentId: { in: assessments.map((a) => a.id) },
            },
            orderBy: { attemptNumber: "asc" },
          });

    const refreshedAttempts: AssessmentAttempt[] = [];
    for (const attempt of attempts) {
      refreshedAttempts.push(await expireAttemptIfNeeded(attempt));
    }

    const attemptsByAssessment = new Map<string, AssessmentAttempt[]>();
    for (const a of refreshedAttempts) {
      const list = attemptsByAssessment.get(a.assessmentId) ?? [];
      list.push(a);
      attemptsByAssessment.set(a.assessmentId, list);
    }

    const finalLock = await evaluateCourseFinalLock(
      studentId,
      enrollment.id,
      courseId,
    );

    const lessonQuizzes = assessments.filter(
      (a) => a.scope === AssessmentScope.LESSON_QUIZ,
    );
    const courseFinal =
      assessments.find((a) => a.scope === AssessmentScope.COURSE_FINAL) ?? null;

    const { loadSubmissionStatusesForAssessments } = await import(
      "./assessmentSubmission.service.js"
    );
    const submissionByAssessment = await loadSubmissionStatusesForAssessments(
      studentId,
      assessments.map((a) => a.id),
    );
    const fileStates = await loadAssignmentFileStates(
      assessments.map((a) => a.id),
    );

    const rules = await professionalAttemptRules(studentId, courseId);
    const lessonAssessments = lessonQuizzes.map((a) =>
      toProgressItem(
        a,
        attemptsByAssessment.get(a.id) ?? [],
        {
          locked: false,
          lockReason: null,
        },
        submissionByAssessment.get(a.id) ?? null,
        fileStates.get(a.id),
        rules,
      ),
    );

    const courseFinalAssessment =
      courseFinal && !finalLock.locked
        ? toProgressItem(
            courseFinal,
            attemptsByAssessment.get(courseFinal.id) ?? [],
            finalLock,
            submissionByAssessment.get(courseFinal.id) ?? null,
            fileStates.get(courseFinal.id),
            rules,
          )
        : null;

    // Fix isLocked for disabled/exhausted etc.
    for (const item of lessonAssessments) {
      item.isLocked = item.uiStatus === "locked";
    }
    if (courseFinalAssessment) {
      courseFinalAssessment.isLocked =
        courseFinalAssessment.uiStatus === "locked";
    }

    const blockers: string[] = [];
    if (!lessonStats.completeRequired) {
      blockers.push("REQUIRED_LESSONS_INCOMPLETE");
    }
    const quizGate = await requiredLessonQuizzesPassed(studentId, courseId);
    if (!quizGate.complete) {
      blockers.push("REQUIRED_LESSON_QUIZZES_INCOMPLETE");
    }
    if (
      courseFinal?.isEnabled &&
      !refreshedAttempts.some(
        (a) =>
          a.assessmentId === courseFinal.id &&
          a.status === AssessmentAttemptStatus.PASSED,
      )
    ) {
      blockers.push("COURSE_FINAL_NOT_PASSED");
    }

    const finalPassed = Boolean(
      courseFinal &&
        refreshedAttempts.some(
          (a) =>
            a.assessmentId === courseFinal.id &&
            a.status === AssessmentAttemptStatus.PASSED,
        ),
    );

    return {
      courseId,
      enrollmentId: enrollment.id,
      progressPercent: enrollment.progressPercent,
      completedAt: enrollment.completedAt?.toISOString() ?? null,
      completionSource: enrollment.completionSource ?? null,
      requiredLessonsCompleted: lessonStats.requiredCompleted,
      requiredLessonsTotal: lessonStats.requiredTotal,
      allPublishedLessonsCompleted: lessonStats.allPublishedCompleted,
      lessonAssessments,
      courseFinalAssessment,
      blockers,
      certificateEligible: enrollment.status === EnrollmentStatus.COMPLETED,
      notes: {
        blocksLessonCompletionEnforcedInLegacyProgress: false,
        enrollmentCompletedOnFinalPass: true,
        finalPassed,
      },
    };
  });
}

export async function getLessonAssessmentForStudent(
  studentId: string,
  lessonId: string,
) {
  return withAssessmentSchemaReady(async () => {
    const lesson = await prisma.lesson.findFirst({
      where: {
        id: lessonId,
        status: LessonStatus.PUBLISHED,
        course: studentCourseWhere(),
      },
      select: { id: true, courseId: true, title: true },
    });
    if (!lesson) {
      throw new AppError("NOT_FOUND", "الدرس غير متاح.", 404);
    }

    const { enrollment } = await loadActiveEnrollment(
      studentId,
      lesson.courseId,
    );

    const assessment = await prisma.assessment.findFirst({
      where: {
        lessonId: lesson.id,
        scope: AssessmentScope.LESSON_QUIZ,
      },
    });

    if (!assessment) {
      return {
        lessonId: lesson.id,
        courseId: lesson.courseId,
        enrollmentId: enrollment.id,
        assessment: null,
        uiStatus: "not_configured" as StudentAssessmentUiStatus,
        isLocked: false,
        lockReason: null,
        canStart: false,
        attemptsUsed: 0,
        attemptsRemaining: 0,
        bestScore: null,
        passed: false,
        inProgressAttemptId: null,
        latestAttempt: null,
        attempts: [] as AttemptSummaryPublic[],
      };
    }

    let attempts = await prisma.assessmentAttempt.findMany({
      where: { assessmentId: assessment.id, studentId },
      orderBy: { attemptNumber: "asc" },
    });
    attempts = await Promise.all(attempts.map((a) => expireAttemptIfNeeded(a)));

    const { loadSubmissionStatusesForAssessments } = await import(
      "./assessmentSubmission.service.js"
    );
    const submissionMap = await loadSubmissionStatusesForAssessments(
      studentId,
      [assessment.id],
    );

    const item = toProgressItem(
      assessment,
      attempts,
      {
        locked: false,
        lockReason: null,
      },
      submissionMap.get(assessment.id) ?? null,
      await loadAssignmentFileState(assessment.id),
      await professionalAttemptRules(studentId, assessment.courseId),
    );
    item.isLocked = item.uiStatus === "locked";

    const canStart =
      assessment.deliveryMode !== AssessmentDeliveryMode.PDF_ASSIGNMENT &&
      assessment.isEnabled &&
      (item.uiStatus === "available" ||
        item.uiStatus === "failed" ||
        item.uiStatus === "in_progress" ||
        (item.uiStatus === "passed" && item.attemptsRemaining > 0));

    return {
      lessonId: lesson.id,
      courseId: lesson.courseId,
      enrollmentId: enrollment.id,
      assessment: mapAssessmentSummary(assessment),
      uiStatus: item.uiStatus,
      isLocked: item.isLocked,
      lockReason: item.lockReason,
      canStart,
      attemptsUsed: item.attemptsUsed,
      attemptsRemaining: item.attemptsRemaining,
      bestScore: item.bestScore,
      passed: item.passed,
      inProgressAttemptId: item.inProgressAttemptId,
      latestAttempt: attempts.length
        ? mapAttemptSummary(attempts[attempts.length - 1]!)
        : null,
      attempts: attempts.map(mapAttemptSummary),
    };
  });
}

export async function getCourseFinalAssessmentForStudent(
  studentId: string,
  courseId: string,
) {
  return withAssessmentSchemaReady(async () => {
    const { enrollment } = await loadActiveEnrollment(studentId, courseId);
    const lock = await evaluateCourseFinalLock(
      studentId,
      enrollment.id,
      courseId,
    );

    const assessment = await prisma.assessment.findFirst({
      where: { courseId, scope: AssessmentScope.COURSE_FINAL },
    });

    if (!assessment) {
      return {
        courseId,
        enrollmentId: enrollment.id,
        assessment: null,
        uiStatus: "not_configured" as StudentAssessmentUiStatus,
        isLocked: false,
        lockReason: null,
        canStart: false,
        attemptsUsed: 0,
        attemptsRemaining: 0,
        bestScore: null,
        passed: false,
        inProgressAttemptId: null,
        latestAttempt: null,
        attempts: [] as AttemptSummaryPublic[],
        availability: lock,
      };
    }

    let attempts = await prisma.assessmentAttempt.findMany({
      where: { assessmentId: assessment.id, studentId },
      orderBy: { attemptNumber: "asc" },
    });
    attempts = await Promise.all(attempts.map((a) => expireAttemptIfNeeded(a)));

    const { loadSubmissionStatusesForAssessments } = await import(
      "./assessmentSubmission.service.js"
    );
    const submissionMap = await loadSubmissionStatusesForAssessments(
      studentId,
      [assessment.id],
    );

    const item = toProgressItem(
      assessment,
      attempts,
      lock,
      submissionMap.get(assessment.id) ?? null,
      await loadAssignmentFileState(assessment.id),
      await professionalAttemptRules(studentId, assessment.courseId),
    );
    item.isLocked = item.uiStatus === "locked";

    // Do not expose final assessment as available while required lessons/quizzes gate is locked.
    if (lock.locked) {
      return {
        courseId,
        enrollmentId: enrollment.id,
        assessment: null,
        uiStatus: "locked" as StudentAssessmentUiStatus,
        isLocked: true,
        lockReason: lock.lockReason,
        canStart: false,
        attemptsUsed: item.attemptsUsed,
        attemptsRemaining: item.attemptsRemaining,
        bestScore: item.bestScore,
        passed: item.passed,
        inProgressAttemptId: null,
        latestAttempt: null,
        attempts: [] as AttemptSummaryPublic[],
        availability: lock,
      };
    }

    const canStart =
      assessment.deliveryMode !== AssessmentDeliveryMode.PDF_ASSIGNMENT &&
      assessment.isEnabled &&
      (item.uiStatus === "available" ||
        item.uiStatus === "failed" ||
        item.uiStatus === "in_progress" ||
        (item.uiStatus === "passed" && item.attemptsRemaining > 0));

    return {
      courseId,
      enrollmentId: enrollment.id,
      assessment: mapAssessmentSummary(assessment),
      uiStatus: item.uiStatus,
      isLocked: item.isLocked,
      lockReason: item.lockReason,
      canStart,
      attemptsUsed: item.attemptsUsed,
      attemptsRemaining: item.attemptsRemaining,
      bestScore: item.bestScore,
      passed: item.passed,
      inProgressAttemptId: item.inProgressAttemptId,
      latestAttempt: attempts.length
        ? mapAttemptSummary(attempts[attempts.length - 1]!)
        : null,
      attempts: attempts.map(mapAttemptSummary),
      availability: lock,
    };
  });
}

async function loadAssessmentForStudentStart(
  studentId: string,
  assessmentId: string,
): Promise<{
  assessment: AssessmentWithQuestions;
  enrollment: { id: string };
}> {
  const assessment = await prisma.assessment.findUnique({
    where: { id: assessmentId },
    include: assessmentIncludeQuestions,
  });

  if (!assessment) {
    throw new AppError("NOT_FOUND", "التقييم غير موجود.", 404);
  }

  if (
    assessment.scope === AssessmentScope.LESSON_QUIZ &&
    !assessment.lessonId
  ) {
    throw new AppError(
      "ASSESSMENT_INVALID",
      "إعداد اختبار الدرس غير صالح.",
      400,
    );
  }
  if (
    assessment.scope === AssessmentScope.COURSE_FINAL &&
    assessment.lessonId
  ) {
    throw new AppError(
      "ASSESSMENT_INVALID",
      "إعداد الامتحان النهائي غير صالح.",
      400,
    );
  }

  const { enrollment } = await loadActiveEnrollment(
    studentId,
    assessment.courseId,
  );

  if (assessment.scope === AssessmentScope.LESSON_QUIZ) {
    const lesson = await prisma.lesson.findFirst({
      where: {
        id: assessment.lessonId!,
        courseId: assessment.courseId,
        status: LessonStatus.PUBLISHED,
      },
      select: { id: true },
    });
    if (!lesson) {
      throw new AppError("NOT_FOUND", "الدرس المرتبط بالتقييم غير متاح.", 404);
    }
  }

  if (!assessment.isEnabled) {
    throw new AppError("ASSESSMENT_DISABLED", "التقييم غير مفعّل حالياً.", 403);
  }

  if (assessment.deliveryMode === AssessmentDeliveryMode.PDF_ASSIGNMENT) {
    throw new AppError(
      "ASSESSMENT_INVALID",
      "اختبارات ملفات PDF لا تُبدأ كمحاولة أسئلة داخل المنصة. حمّل الملف واستخدم برومت المدقق.",
      400,
    );
  }

  if (assessment.scope === AssessmentScope.COURSE_FINAL) {
    const lock = await evaluateCourseFinalLock(
      studentId,
      enrollment.id,
      assessment.courseId,
    );
    if (lock.locked) {
      throw new AppError(
        "ASSESSMENT_LOCKED",
        lock.lockReason ?? "الامتحان النهائي مقفل حالياً.",
        403,
      );
    }
  }

  const activeQuestions = assessment.questions.filter((q) => q.isActive);
  if (activeQuestions.length === 0) {
    throw new AppError(
      "ASSESSMENT_EMPTY",
      "لا توجد أسئلة مفعّلة في هذا التقييم.",
      400,
    );
  }

  return {
    assessment: { ...assessment, questions: activeQuestions },
    enrollment,
  };
}

export async function startAssessmentAttempt(
  studentId: string,
  assessmentId: string,
) {
  return withAssessmentSchemaReady(async () => {
    const { assessment, enrollment } = await loadAssessmentForStudentStart(
      studentId,
      assessmentId,
    );

    let attempts = await prisma.assessmentAttempt.findMany({
      where: { assessmentId: assessment.id, studentId },
      orderBy: { attemptNumber: "asc" },
    });
    attempts = await Promise.all(attempts.map((a) => expireAttemptIfNeeded(a)));

    const rules = await professionalAttemptRules(studentId, assessment.courseId);
    const inProgress = attempts.find(
      (a) => a.status === AssessmentAttemptStatus.IN_PROGRESS && (!rules?.since || a.startedAt > rules.since),
    );
    if (inProgress) {
      return {
        reused: true,
        attemptId: inProgress.id,
        assessmentId: assessment.id,
        scope: assessment.scope,
        status: inProgress.status,
        startedAt: inProgress.startedAt.toISOString(),
        expiresAt: inProgress.expiresAt?.toISOString() ?? null,
        remainingSeconds: remainingSecondsFromExpiresAt(inProgress.expiresAt),
        attempt: mapAttemptSummary(inProgress),
        assessment: mapAssessmentSummary(assessment),
        questions: mapQuestionsPublic(assessment.questions),
      };
    }

    const window = countingAttempts(attempts, assessment.maxAttempts, rules);
    const used = window.attempts.filter((a) =>
      isConsumingAttemptStatus(a.status),
    ).length;
    if (used >= assessment.maxAttempts) {
      throw new AppError(
        "ATTEMPTS_EXHAUSTED",
        window.retryAt ? `استنفدت محاولات هذه الجولة. ${retryAtText(window.retryAt)}` : "استنفدت جميع المحاولات المتاحة لهذا التقييم.",
        403,
      );
    }

    const nextNumber =
      attempts.reduce((max, a) => Math.max(max, a.attemptNumber), 0) + 1;
    const now = new Date();
    const expiresAt =
      assessment.timeLimitMinutes != null && assessment.timeLimitMinutes > 0
        ? new Date(now.getTime() + assessment.timeLimitMinutes * 60_000)
        : null;

    const created = await prisma.assessmentAttempt.create({
      data: {
        assessmentId: assessment.id,
        courseId: assessment.courseId,
        lessonId: assessment.lessonId,
        studentId,
        enrollmentId: enrollment.id,
        attemptNumber: nextNumber,
        status: AssessmentAttemptStatus.IN_PROGRESS,
        startedAt: now,
        expiresAt,
      },
    });

    return {
      reused: false,
      attemptId: created.id,
      assessmentId: assessment.id,
      scope: assessment.scope,
      status: created.status,
      startedAt: created.startedAt.toISOString(),
      expiresAt: created.expiresAt?.toISOString() ?? null,
      remainingSeconds: remainingSecondsFromExpiresAt(created.expiresAt),
      attempt: mapAttemptSummary(created),
      assessment: mapAssessmentSummary(assessment),
      questions: mapQuestionsPublic(assessment.questions),
    };
  });
}

async function loadOwnedAttempt(
  studentId: string,
  attemptId: string,
): Promise<AssessmentAttempt> {
  const attempt = await prisma.assessmentAttempt.findUnique({
    where: { id: attemptId },
  });
  if (!attempt || attempt.studentId !== studentId) {
    throw new AppError("NOT_FOUND", "المحاولة غير موجودة.", 404);
  }
  return expireAttemptIfNeeded(attempt);
}

export async function getAssessmentAttemptForStudent(
  studentId: string,
  attemptId: string,
) {
  return withAssessmentSchemaReady(async () => {
    const attempt = await loadOwnedAttempt(studentId, attemptId);

    const assessment = await prisma.assessment.findUnique({
      where: { id: attempt.assessmentId },
      include: assessmentIncludeQuestions,
    });
    if (!assessment) {
      throw new AppError("NOT_FOUND", "التقييم غير موجود.", 404);
    }

    await loadActiveEnrollment(studentId, assessment.courseId);

    const answers = await prisma.assessmentAnswer.findMany({
      where: { attemptId: attempt.id },
    });

    return {
      attemptId: attempt.id,
      assessmentId: assessment.id,
      scope: assessment.scope,
      status: attempt.status,
      startedAt: attempt.startedAt.toISOString(),
      expiresAt: attempt.expiresAt?.toISOString() ?? null,
      remainingSeconds:
        attempt.status === AssessmentAttemptStatus.IN_PROGRESS
          ? remainingSecondsFromExpiresAt(attempt.expiresAt)
          : null,
      attempt: mapAttemptSummary(attempt),
      assessment: mapAssessmentSummary(assessment),
      questions: mapQuestionsPublic(assessment.questions),
      answers: answers.map((a) => ({
        questionId: a.questionId,
        selectedChoiceIds: a.selectedChoiceIds as string[],
      })),
      correctAnswersHidden: true,
    };
  });
}

export async function submitAssessmentAttempt(
  studentId: string,
  attemptId: string,
  bodyAnswers: AssessmentSubmitAnswer[],
) {
  return withAssessmentSchemaReady(async () => {
    const attempt = await loadOwnedAttempt(studentId, attemptId);

    if (attempt.status === AssessmentAttemptStatus.EXPIRED) {
      throw new AppError("ATTEMPT_EXPIRED", "انتهى وقت هذه المحاولة.", 400);
    }

    if (attempt.status !== AssessmentAttemptStatus.IN_PROGRESS) {
      throw new AppError(
        "ATTEMPT_NOT_IN_PROGRESS",
        "لا يمكن إرسال إجابات لمحاولة غير جارية.",
        400,
      );
    }

    const assessment = await prisma.assessment.findUnique({
      where: { id: attempt.assessmentId },
      include: assessmentIncludeQuestions,
    });
    if (!assessment) {
      throw new AppError("NOT_FOUND", "التقييم غير موجود.", 404);
    }

    await loadActiveEnrollment(studentId, assessment.courseId);

    const activeQuestions = assessment.questions.filter((q) => q.isActive);
    const questionById = new Map(activeQuestions.map((q) => [q.id, q]));

    const answerByQuestion = new Map<string, string[]>();
    for (const ans of bodyAnswers) {
      if (!questionById.has(ans.questionId)) {
        throw new AppError(
          "INVALID_ANSWER",
          "إحدى الإجابات تشير إلى سؤال غير صالح.",
          400,
        );
      }
      if (ans.selectedChoiceIds.length !== 1) {
        throw new AppError(
          "INVALID_ANSWER",
          "يجب اختيار إجابة واحدة فقط لكل سؤال موضوعي.",
          400,
        );
      }
      answerByQuestion.set(ans.questionId, [...new Set(ans.selectedChoiceIds)]);
    }

    let pointsAwardedTotal = 0;
    let pointsPossible = 0;
    const gradedRows: {
      questionId: string;
      selectedChoiceIds: string[];
      isCorrect: boolean;
      pointsAwarded: number;
    }[] = [];

    for (const question of activeQuestions) {
      pointsPossible += question.points;
      const selected = answerByQuestion.get(question.id) ?? [];
      const validChoiceIds = new Set(question.choices.map((c) => c.id));
      for (const id of selected) {
        if (!validChoiceIds.has(id)) {
          throw new AppError(
            "INVALID_CHOICE",
            "إحدى الإجابات تشير إلى خيار غير صالح.",
            400,
          );
        }
      }

      const correctChoiceIds = question.choices
        .filter((c) => c.isCorrect)
        .map((c) => c.id);

      const graded = gradeObjectiveQuestion({
        questionType: question.questionType,
        points: question.points,
        correctChoiceIds,
        selectedChoiceIds: selected,
      });

      pointsAwardedTotal += graded.pointsAwarded;
      gradedRows.push({
        questionId: question.id,
        selectedChoiceIds: selected,
        isCorrect: graded.isCorrect,
        pointsAwarded: graded.pointsAwarded,
      });
    }

    const score = computeScorePercent(pointsAwardedTotal, pointsPossible);
    const passed = score >= assessment.passingScore;
    const now = new Date();
    const status = passed
      ? AssessmentAttemptStatus.PASSED
      : AssessmentAttemptStatus.FAILED;

    const updated = await prisma.$transaction(async (tx) => {
      // Claim first: two simultaneous submissions of one attempt must not both be graded.
      const claim = await tx.assessmentAttempt.updateMany({
        where: { id: attempt.id, status: AssessmentAttemptStatus.IN_PROGRESS },
        data: { status, submittedAt: now },
      });
      if (claim.count === 0) {
        throw new AppError("ATTEMPT_NOT_IN_PROGRESS", "لا يمكن إرسال إجابات لمحاولة غير جارية.", 400);
      }
      await tx.assessmentAnswer.deleteMany({ where: { attemptId: attempt.id } });
      if (gradedRows.length > 0) {
        await tx.assessmentAnswer.createMany({
          data: gradedRows.map((row) => ({
            attemptId: attempt.id,
            questionId: row.questionId,
            selectedChoiceIds: row.selectedChoiceIds,
            isCorrect: row.isCorrect,
            pointsAwarded: row.pointsAwarded,
          })),
        });
      }

      const attemptRow = await tx.assessmentAttempt.update({
        where: { id: attempt.id },
        data: {
          status,
          submittedAt: now,
          gradedAt: now,
          score,
          passed,
        },
      });

      if (passed && assessment.scope === AssessmentScope.COURSE_FINAL) {
        await tx.enrollment.update({
          where: { id: attempt.enrollmentId },
          data: {
            status: EnrollmentStatus.COMPLETED,
            completedAt: now,
            completionSource: EnrollmentCompletionSource.COURSE_FINAL_PASS,
            courseFinalPassedAt: now,
            courseFinalAttemptId: attempt.id,
          },
        });
      }

      return attemptRow;
    });
    // The final (or a quiz) is often the last missing requirement.
    await syncAutomaticQualificationSafe(attempt.courseId, [studentId]);

    if (passed && assessment.scope === AssessmentScope.COURSE_FINAL) {
      void ensureCertificateAfterCourseCompletion(attempt.enrollmentId, {
        actorId: studentId,
      });
    }

    const showImmediate = assessment.showResultImmediately;
    const review = assessment.allowAnswerReview && showImmediate;

    return {
      attemptId: updated.id,
      assessmentId: assessment.id,
      scope: assessment.scope,
      attempt: mapAttemptSummary(updated),
      assessment: mapAssessmentSummary(assessment),
      enrollmentCompleted:
        passed && assessment.scope === AssessmentScope.COURSE_FINAL,
      result: showImmediate
        ? {
            score,
            passed,
            status,
            pointsAwarded: pointsAwardedTotal,
            pointsPossible,
            passingScore: assessment.passingScore,
          }
        : {
            status: AssessmentAttemptStatus.SUBMITTED,
            message: "تم استلام إجاباتك. ستظهر النتيجة لاحقاً.",
          },
      answers: gradedRows.map((row) => ({
        questionId: row.questionId,
        selectedChoiceIds: row.selectedChoiceIds,
        ...(showImmediate
          ? {
              isCorrect: row.isCorrect,
              pointsAwarded: row.pointsAwarded,
            }
          : {}),
        ...(review
          ? {
              correctChoiceIds: questionById
                .get(row.questionId)!
                .choices.filter((c) => c.isCorrect)
                .map((c) => c.id),
            }
          : {}),
      })),
    };
  });
}

export async function getAssessmentAttemptResultForStudent(
  studentId: string,
  attemptId: string,
) {
  return withAssessmentSchemaReady(async () => {
    const attempt = await loadOwnedAttempt(studentId, attemptId);

    if (attempt.status === AssessmentAttemptStatus.IN_PROGRESS) {
      throw new AppError(
        "RESULT_NOT_READY",
        "المحاولة ما زالت جارية؛ أرسل الإجابات أولاً.",
        400,
      );
    }

    const assessment = await prisma.assessment.findUnique({
      where: { id: attempt.assessmentId },
      include: assessmentIncludeQuestions,
    });
    if (!assessment) {
      throw new AppError("NOT_FOUND", "التقييم غير موجود.", 404);
    }

    await loadActiveEnrollment(studentId, assessment.courseId);

    const allAttempts = await prisma.assessmentAttempt.findMany({
      where: { assessmentId: assessment.id, studentId },
      orderBy: { attemptNumber: "asc" },
    });
    const used = countingAttempts(allAttempts, assessment.maxAttempts, await professionalAttemptRules(studentId, assessment.courseId)).attempts.filter((a) =>
      isConsumingAttemptStatus(a.status),
    ).length;
    const attemptsRemaining = Math.max(0, assessment.maxAttempts - used);
    const canRetry =
      attemptsRemaining > 0 &&
      !allAttempts.some(
        (a) => a.status === AssessmentAttemptStatus.IN_PROGRESS,
      );

    if (
      !assessment.showResultImmediately &&
      attempt.status === AssessmentAttemptStatus.SUBMITTED
    ) {
      return {
        attemptId: attempt.id,
        assessmentId: assessment.id,
        score: null,
        passed: null,
        passingScore: assessment.passingScore,
        attemptsUsed: used,
        attemptsRemaining,
        canRetry,
        showResultImmediately: false,
        allowAnswerReview: assessment.allowAnswerReview,
        certificateEligible: false,
        resultPending: true,
        message: "النتيجة غير متاحة بعد.",
        review: null,
      };
    }

    const answers = await prisma.assessmentAnswer.findMany({
      where: { attemptId: attempt.id },
    });
    const questionById = new Map(
      assessment.questions.map((q) => [q.id, q] as const),
    );

    const review = assessment.allowAnswerReview
      ? {
          questions: assessment.questions
            .filter((q) => q.isActive)
            .map((q) => {
              const ans = answers.find((a) => a.questionId === q.id);
              return {
                id: q.id,
                questionText: q.questionText,
                questionType: q.questionType,
                points: q.points,
                explanation: q.explanation,
                selectedChoiceIds: (ans?.selectedChoiceIds as string[]) ?? [],
                isCorrect: ans?.isCorrect ?? null,
                pointsAwarded: ans?.pointsAwarded ?? null,
                correctChoiceIds: q.choices
                  .filter((c) => c.isCorrect)
                  .map((c) => c.id),
                choices: q.choices.map((c) => ({
                  id: c.id,
                  choiceText: c.choiceText,
                  sortOrder: c.sortOrder,
                  isCorrect: c.isCorrect,
                })),
              };
            }),
        }
      : null;

    return {
      attemptId: attempt.id,
      assessmentId: assessment.id,
      score: attempt.score,
      passed: attempt.passed,
      passingScore: assessment.passingScore,
      attemptsUsed: used,
      attemptsRemaining,
      canRetry,
      showResultImmediately: assessment.showResultImmediately,
      allowAnswerReview: assessment.allowAnswerReview,
      certificateEligible: false,
      resultPending: false,
      attempt: mapAttemptSummary(attempt),
      review,
    };
  });
}
