import {
  AssessmentAttemptStatus,
  AssessmentDeliveryMode,
  AssessmentGradingSource,
  AssessmentScope,
  AssessmentSubmissionReviewStatus,
  EnrollmentStatus,
  LessonStatus,
  PracticalAssignmentStatus,
  PracticalSubmissionStatus,
  type Prisma,
} from "@prisma/client";
import type { QualificationStatus } from "@studyhouse/shared";
import type { Request } from "express";
import { createHash } from "node:crypto";

import { AppError } from "../lib/AppError.js";
import { prisma } from "../lib/prisma.js";
import { isPracticalPassEvidence, mockEvidenceAllowed, UNCOUNTED_SUBMISSION_STATUSES } from "../lib/qualificationEvidence.js";
import { writeAuditLog } from "./audit.service.js";
import { createNotification } from "./notification.service.js";

type Db = Prisma.TransactionClient;

export type TaskEvidence = {
  assignmentId: string;
  title: string;
  lessonTitle: string;
  isRequired: boolean;
  attempts: number;
  bestScore: number | null;
  latestScore: number | null;
  latestStatus: PracticalSubmissionStatus | null;
  passed: boolean;
  /** The passing evidence came from the mock evaluator (only possible outside production, when explicitly allowed). */
  mockEvidence: boolean;
  /** The submission that proves the pass (newest first). */
  passingSubmissionId: string | null;
  skills: { key: string; title: string; earned: number; max: number }[];
};

/** Reasons a professional track cannot qualify anyone yet (fails closed). */
export type PolicyConfigurationIssue =
  | "NO_REQUIRED_LESSONS"
  | "LESSON_WITHOUT_AUTOMATIC_EVIDENCE"
  | "NO_REQUIRED_TASKS"
  | "TASK_WITHOUT_AI_GRADING"
  | "TASK_NOT_GRADABLE"
  | "NO_AUTO_GRADED_FINAL"
  | "FINAL_REVEALS_ANSWERS"
  | "THRESHOLD_TOO_LOW";

export type QualificationResult = {
  /** Fully automatic: derived from evaluations and the course policy on every read. */
  status: QualificationStatus;
  policy: {
    enabled: boolean;
    requireAllRequiredTasks: boolean;
    requireLessonQuizzesPassed: boolean;
    requireFinalAssessment: boolean;
    requireAllRequiredLessons: boolean;
    professionalTrack: boolean;
    minAverageScore: number | null;
  } | null;
  configurationIssues: PolicyConfigurationIssue[];
  /** Approved version this learner is pinned to; null = measured against the live requirements. */
  policyVersion: number | null;
  award: { id: string; qualifiedAt: Date } | null;
  /** An award that its own evidence no longer supports. */
  brokenAwardId: string | null;
  enrollment: { id: string; status: EnrollmentStatus; valid: boolean; evidenceValidFrom: Date | null } | null;
  lessons: { required: boolean; total: number; completed: number; satisfied: boolean };
  tasks: TaskEvidence[];
  missingRequired: string[];
  failedRequired: string[];
  quizzes: { total: number; passed: number; satisfied: boolean };
  finalAssessment: { required: boolean; passed: boolean; attemptId: string | null };
  averageBestScore: number | null;
  skillBreakdown: { key: string; title: string; percent: number }[];
};

/** Passing the auto-graded final moves an enrollment to COMPLETED, so both are valid. REVOKED never is. */
export function isValidEnrollmentStatus(status: EnrollmentStatus): boolean {
  return status === EnrollmentStatus.ACTIVE || status === EnrollmentStatus.COMPLETED;
}

/** Owner policy for the professional track: a task needs more than 80, the final at least 80. */
const MIN_PROFESSIONAL_THRESHOLD = 80;

type LessonRequirement = { id: string; videoId: string | null; durationSeconds: number | null; quizIds: string[] };
type TaskRequirement = { id: string; title: string; lessonTitle: string; isRequired: boolean; passThreshold: number };
/** Exactly what an approved version freezes. */
type FrozenRequirements = {
  minAverageScore: number | null;
  minLessonCoveragePercent: number;
  lessons: LessonRequirement[];
  lessonQuizIds: string[];
  requiredTasks: { id: string; versionId: string | null; passThreshold: number }[];
  finalAssessment: { id: string; passingScore: number; maxAttempts: number; questionCount: number; questionsHash: string } | null;
};
type Requirements = {
  policy: Prisma.CourseQualificationPolicyGetPayload<object> | null;
  professional: boolean;
  version: number | null;
  tasks: TaskRequirement[];
  quizIds: string[];
  lessons: LessonRequirement[];
  finalIds: string[];
  final: { ids: string[]; passingScore: number } | null;
  minAverageScore: number | null;
  issues: PolicyConfigurationIssue[];
  requireTasks: boolean;
  requireLessons: boolean;
  requireFinal: boolean;
  requireQuizzes: boolean;
  frozen: FrozenRequirements;
};

/** Everything that defines a course's live requirements, loaded once per computation. */
async function loadRequirements(courseId: string, db: Db): Promise<Requirements> {
  const [policy, assignments, quizAssessments, finals, requiredLessons] = await Promise.all([
    db.courseQualificationPolicy.findUnique({ where: { courseId } }),
    db.practicalAssignment.findMany({
      where: { courseId, status: PracticalAssignmentStatus.PUBLISHED, qualificationRelevant: true },
      select: { id: true, title: true, isRequired: true, aiEnabled: true, passThreshold: true, publishedVersionId: true, lesson: { select: { title: true } } },
      orderBy: { sortOrder: "asc" },
    }),
    db.assessment.findMany({
      where: { courseId, scope: AssessmentScope.LESSON_QUIZ, isEnabled: true },
      select: { id: true, lessonId: true, deliveryMode: true, isRequiredForCourseProgress: true, _count: { select: { questions: { where: { isActive: true } } } } },
    }),
    db.assessment.findMany({
      where: { courseId, scope: AssessmentScope.COURSE_FINAL },
      select: { id: true, isEnabled: true, deliveryMode: true, passingScore: true, maxAttempts: true, allowAnswerReview: true, questions: { where: { isActive: true }, orderBy: { id: "asc" }, select: { id: true, points: true, questionText: true, choices: { orderBy: { id: "asc" }, select: { id: true, choiceText: true, isCorrect: true } } } } },
    }),
    db.lesson.findMany({ where: { courseId, status: LessonStatus.PUBLISHED, isRequired: true }, select: { id: true, youtubeVideoId: true, durationSeconds: true }, orderBy: { id: "asc" } }),
  ]);
  const professional = !!policy?.professionalTrack;
  const autoFinal = finals.find((f) => f.isEnabled && f.deliveryMode === AssessmentDeliveryMode.QUIZ && f.questions.length > 0) ?? null;
  const required = assignments.filter((a) => a.isRequired);
  const autoQuizzes = quizAssessments.filter((q) => q.deliveryMode === AssessmentDeliveryMode.QUIZ && q._count.questions > 0);
  const requiredIds = new Set(requiredLessons.map((l) => l.id));
  const lessons: LessonRequirement[] = requiredLessons.map((l) => ({
    id: l.id,
    videoId: l.youtubeVideoId,
    durationSeconds: l.durationSeconds,
    // Only a lesson without a video is proven by its automatic quiz instead of playback.
    quizIds: l.youtubeVideoId ? [] : autoQuizzes.filter((q) => q.lessonId === l.id && q.isRequiredForCourseProgress).map((q) => q.id).sort(),
  }));
  // A professional track always needs the required quizzes of its required lessons; the switch adds the optional ones.
  const quizIds = professional
    ? autoQuizzes.filter((q) => policy.requireLessonQuizzesPassed || (q.isRequiredForCourseProgress && (!q.lessonId || requiredIds.has(q.lessonId)))).map((q) => q.id).sort()
    : quizAssessments.map((q) => q.id);

  const issues: PolicyConfigurationIssue[] = [];
  if (professional) {
    const versions = await db.practicalAssignmentVersion.findMany({ where: { id: { in: required.flatMap((a) => a.publishedVersionId ?? []) } } });
    const gradable = (id: string | null) => {
      const v = versions.find((x) => x.id === id);
      const rubric = Array.isArray(v?.rubricJson) ? (v.rubricJson as { maxPoints?: number }[]) : [];
      return !!v?.modelAnswerText.trim() && rubric.reduce((n, c) => n + (c.maxPoints ?? 0), 0) === 100;
    };
    if (!lessons.length) issues.push("NO_REQUIRED_LESSONS");
    if (lessons.some((l) => (l.videoId ? !l.durationSeconds : !l.quizIds.length))) issues.push("LESSON_WITHOUT_AUTOMATIC_EVIDENCE");
    if (!required.length) issues.push("NO_REQUIRED_TASKS");
    if (required.some((a) => !a.aiEnabled)) issues.push("TASK_WITHOUT_AI_GRADING");
    if (required.some((a) => !gradable(a.publishedVersionId))) issues.push("TASK_NOT_GRADABLE");
    if (!autoFinal) issues.push("NO_AUTO_GRADED_FINAL");
    if (autoFinal?.allowAnswerReview) issues.push("FINAL_REVEALS_ANSWERS");
    const graded = versions.map((v) => v.passThreshold).concat(required.map((a) => a.passThreshold), autoFinal ? [autoFinal.passingScore] : []);
    if (graded.some((t) => t < MIN_PROFESSIONAL_THRESHOLD)) issues.push("THRESHOLD_TOO_LOW");
  }
  return {
    policy,
    professional,
    version: null,
    tasks: assignments.map((a) => ({ id: a.id, title: a.title, lessonTitle: a.lesson.title, isRequired: a.isRequired, passThreshold: a.passThreshold })),
    quizIds,
    lessons,
    finalIds: finals.map((f) => f.id),
    final: autoFinal ? { ids: [autoFinal.id], passingScore: autoFinal.passingScore } : null,
    minAverageScore: policy?.minAverageScore ?? null,
    issues,
    // A professional track always requires everything, whatever the individual switches say.
    requireTasks: professional || !!policy?.requireAllRequiredTasks,
    requireLessons: professional || !!policy?.requireAllRequiredLessons,
    requireFinal: professional || !!policy?.requireFinalAssessment,
    requireQuizzes: professional || !!policy?.requireLessonQuizzesPassed,
    frozen: {
      minAverageScore: policy?.minAverageScore ?? null,
      minLessonCoveragePercent: policy?.minLessonCoveragePercent ?? 0,
      lessons,
      lessonQuizIds: quizIds,
      requiredTasks: required.map((a) => ({ id: a.id, versionId: a.publishedVersionId, passThreshold: a.passThreshold })).sort((a, b) => a.id.localeCompare(b.id)),
      finalAssessment: autoFinal
        ? { id: autoFinal.id, passingScore: autoFinal.passingScore, maxAttempts: autoFinal.maxAttempts, questionCount: autoFinal.questions.length, questionsHash: sha256(JSON.stringify(autoFinal.questions)) }
        : null,
    },
  };
}

/** The same course measured by an approved version: later edits of the course change neither the list nor the bar. */
async function pinRequirements(live: Requirements, courseId: string, version: number, db: Db): Promise<Requirements> {
  const row = await db.qualificationPolicyVersion.findUnique({ where: { courseId_version: { courseId, version } } });
  if (!row) return { ...live, issues: ["NO_REQUIRED_LESSONS"] }; // cannot happen; fails closed
  const f = row.requirementsJson as unknown as FrozenRequirements;
  const known = await db.practicalAssignment.findMany({ where: { id: { in: f.requiredTasks.map((t) => t.id) } }, select: { id: true, title: true, lesson: { select: { title: true } } } });
  const pinned = new Set(f.requiredTasks.map((t) => t.id));
  return {
    ...live,
    version,
    tasks: [
      ...f.requiredTasks.map((t) => {
        const k = known.find((x) => x.id === t.id);
        return { id: t.id, title: k?.title ?? "مهمة عملية", lessonTitle: k?.lesson.title ?? "", isRequired: true, passThreshold: t.passThreshold };
      }),
      ...live.tasks.filter((t) => !pinned.has(t.id)).map((t) => ({ ...t, isRequired: false })),
    ],
    quizIds: f.lessonQuizIds,
    lessons: f.lessons,
    // A replaced final still proves the pinned requirement when its score reaches the pinned bar.
    final: f.finalAssessment ? { ids: [f.finalAssessment.id, ...(live.final?.ids ?? [])], passingScore: f.finalAssessment.passingScore } : null,
    minAverageScore: f.minAverageScore,
    // The version was complete when it was approved.
    issues: [],
    frozen: f,
  };
}

type AwardEvidence = { tasks: { assignmentId: string; submissionId: string }[]; finalAttemptId: string | null };

/**
 * Derive qualification for many students of one course in a small, fixed number of queries.
 */
export async function computeQualificationForCourse(courseId: string, studentIds: string[], db: Db = prisma): Promise<Map<string, QualificationResult>> {
  const live = await loadRequirements(courseId, db);
  const { policy, professional } = live;
  const [submissions, attempts, passedFinalSubmissions, enrollments, lessonProgress, awards] = await Promise.all([
    db.practicalSubmission.findMany({
      where: { courseId, studentId: { in: studentIds } },
      select: {
        id: true,
        assignmentId: true,
        studentId: true,
        attemptNo: true,
        status: true,
        finalScore: true,
        createdAt: true,
        version: { select: { passThreshold: true } },
        evaluations: { orderBy: { createdAt: "desc" }, take: 1, select: { resultJson: true, isMock: true, passed: true, needsManualReview: true, totalScore: true } },
        reviews: { orderBy: { createdAt: "desc" }, take: 1, select: { newStatus: true } },
      },
      orderBy: { attemptNo: "asc" },
    }),
    db.assessmentAttempt.findMany({
      where: { courseId, studentId: { in: studentIds }, status: { in: [AssessmentAttemptStatus.PASSED, AssessmentAttemptStatus.FAILED] } },
      select: { id: true, assessmentId: true, studentId: true, gradingSource: true, status: true, score: true, startedAt: true },
    }),
    // Staff-reviewed PDF finals: accepted for ordinary courses only.
    professional || !live.finalIds.length
      ? Promise.resolve([] as { studentId: string }[])
      : db.assessmentSubmission.findMany({
          where: { assessmentId: { in: live.finalIds }, studentId: { in: studentIds }, reviewStatus: AssessmentSubmissionReviewStatus.PASSED },
          select: { studentId: true },
        }),
    db.enrollment.findMany({ where: { courseId, studentId: { in: studentIds } }, select: { id: true, studentId: true, status: true, courseFinalPassedAt: true, evidenceValidFrom: true, qualificationPolicyVersion: true } }),
    live.lessons.length || professional
      ? db.lessonProgress.findMany({ where: { studentId: { in: studentIds }, courseId, isCompleted: true }, select: { lessonId: true, enrollmentId: true, evidenceVerifiedAt: true } })
      : Promise.resolve([] as { lessonId: string; enrollmentId: string; evidenceVerifiedAt: Date | null }[]),
    professional ? db.qualificationAward.findMany({ where: { courseId, studentId: { in: studentIds }, revokedAt: null } }) : Promise.resolve([]),
  ]);
  const pinned = new Map<number, Requirements>();
  if (professional) {
    for (const v of new Set(enrollments.flatMap((e) => e.qualificationPolicyVersion ?? []))) pinned.set(v, await pinRequirements(live, courseId, v, db));
  }
  // The strict track never accepts a mock result, whatever a test environment allows elsewhere.
  const mockAllowed = !professional && mockEvidenceAllowed();

  const out = new Map<string, QualificationResult>();
  for (const studentId of studentIds) {
    const enrollment = enrollments.find((e) => e.studentId === studentId) ?? null;
    const req = pinned.get(enrollment?.qualificationPolicyVersion ?? -1) ?? live;
    const cutoff = professional ? (enrollment?.evidenceValidFrom ?? null) : null;
    const counts = (at: Date | null) => !cutoff || (!!at && at > cutoff);
    const allSubs = submissions.filter((s) => s.studentId === studentId);
    const subs = allSubs.filter((s) => counts(s.createdAt));
    const passes = (s: (typeof subs)[number]) => isPracticalPassEvidence(s, { professional, mockAllowed });

    const myAwards = awards.filter((a) => a.studentId === studentId && a.policyVersion === req.version);
    const enrollmentValid = !!enrollment && isValidEnrollmentStatus(enrollment.status);
    // An award falls only with its enrollment or its own evidence, never with a change of the course.
    const award = myAwards.find((a) => {
      const ev = a.evidenceJson as unknown as AwardEvidence;
      return (
        enrollmentValid &&
        (!cutoff || a.qualifiedAt > cutoff) &&
        ev.tasks.every((t) => allSubs.filter((s) => s.id === t.submissionId).every(passes)) &&
        attempts.filter((x) => x.id === ev.finalAttemptId).every((x) => x.status === AssessmentAttemptStatus.PASSED && x.gradingSource === AssessmentGradingSource.AUTO)
      );
    });

    const tasks: TaskEvidence[] = req.tasks.map((a) => {
      const mine = subs.filter((s) => s.assignmentId === a.id);
      // Mock scores never contribute to a qualification average unless explicitly allowed in a test environment.
      const scored = mine.filter((s) => s.finalScore != null && (mockAllowed || s.reviews.length > 0 || !s.evaluations[0]?.isMock));
      const latest = mine[mine.length - 1] ?? null;
      const best = scored.reduce<(typeof scored)[number] | null>((b, s) => (b == null || (s.finalScore ?? 0) > (b.finalScore ?? 0) ? s : b), null);
      const bestCriteria = (best?.evaluations[0]?.resultJson as { criteria?: { key: string; title: string; earnedPoints: number; maxPoints: number }[] } | undefined)?.criteria ?? [];
      const passing = mine.filter((s) => passes(s) && (!professional || (s.evaluations[0]?.totalScore ?? 0) > a.passThreshold));
      return {
        assignmentId: a.id,
        title: a.title,
        lessonTitle: a.lessonTitle,
        isRequired: a.isRequired,
        attempts: mine.filter((s) => !UNCOUNTED_SUBMISSION_STATUSES.includes(s.status)).length,
        bestScore: best?.finalScore ?? null,
        latestScore: latest?.finalScore ?? null,
        latestStatus: latest?.status ?? null,
        passed: passing.length > 0 || (!!award && a.isRequired),
        mockEvidence: passing.length > 0 && passing.every((s) => !!s.evaluations[0]?.isMock),
        passingSubmissionId: passing.at(-1)?.id ?? null,
        skills: bestCriteria.map((c) => ({ key: c.key, title: c.title, earned: c.earnedPoints, max: c.maxPoints })),
      };
    });
    const required = tasks.filter((t) => t.isRequired);
    const missingRequired = required.filter((t) => t.attempts === 0 && !t.passed).map((t) => t.title);
    const failedRequired = required.filter((t) => t.attempts > 0 && !t.passed).map((t) => t.title);

    const passedMine = attempts.filter(
      (q) => q.studentId === studentId && q.status === AssessmentAttemptStatus.PASSED && counts(q.startedAt) && (!professional || q.gradingSource === AssessmentGradingSource.AUTO),
    );
    const passedIds = new Set(passedMine.map((q) => q.assessmentId));
    const passedQuizzes = req.quizIds.filter((id) => passedIds.has(id)).length;
    const quizzes = { total: req.quizIds.length, passed: award ? req.quizIds.length : passedQuizzes, satisfied: !!award || !req.requireQuizzes || passedQuizzes === req.quizIds.length };
    const finalAttempt = professional ? passedMine.find((q) => !!req.final?.ids.includes(q.assessmentId) && (q.score ?? 0) >= req.final.passingScore) : undefined;
    const finalPassed = professional
      ? !!award || !!finalAttempt
      : !!enrollment?.courseFinalPassedAt || passedFinalSubmissions.some((s) => s.studentId === studentId);

    const progress = enrollment ? lessonProgress.filter((p) => p.enrollmentId === enrollment.id) : [];
    const lessonDone = (l: LessonRequirement) => {
      if (professional && !l.videoId) return l.quizIds.some((id) => passedIds.has(id));
      const p = progress.find((x) => x.lessonId === l.id);
      return !!p && (!professional || (!!p.evidenceVerifiedAt && counts(p.evidenceVerifiedAt)));
    };
    const completedLessons = award ? req.lessons.length : req.lessons.filter(lessonDone).length;
    const lessons = {
      required: req.requireLessons,
      total: req.lessons.length,
      completed: completedLessons,
      satisfied: !req.requireLessons || completedLessons >= req.lessons.length,
    };
    const best = tasks.filter((t) => t.bestScore != null).map((t) => t.bestScore!);
    const averageBestScore = best.length ? Math.round(best.reduce((a, b) => a + b, 0) / best.length) : null;

    const skillAgg = new Map<string, { title: string; e: number; m: number }>();
    for (const t of tasks) for (const s of t.skills) {
      const cur = skillAgg.get(s.key) ?? { title: s.title, e: 0, m: 0 };
      cur.e += s.earned;
      cur.m += s.max;
      skillAgg.set(s.key, cur);
    }

    // Pass rule: a task is passed only with a score strictly above its threshold (80): see isPracticalPass.
    let status: QualificationStatus;
    const anyActivity = subs.length > 0 || quizzes.passed > 0 || (req.requireLessons && completedLessons > 0) || (req.requireFinal && finalPassed);
    const inFlight = subs.some((s) => (["QUEUED", "EVALUATING", "UPLOADED"] as string[]).includes(s.status));
    // Only a review that is still open on a task that still matters: an old one never blocks a later pass.
    const manual =
      !professional &&
      tasks.some((t) => !t.passed && t.latestStatus === PracticalSubmissionStatus.MANUAL_REVIEW_REQUIRED && (t.isRequired || !req.requireTasks));
    if (!policy?.enabled || req.tasks.length === 0 || req.issues.length > 0) status = "NOT_CONFIGURED";
    else if (enrollment && !enrollmentValid) status = "REVOKED";
    else if (award) status = "QUALIFIED";
    else if (!enrollment || !anyActivity) status = "NOT_STARTED";
    else if (manual) status = "MANUAL_REVIEW_REQUIRED"; // exceptional human review of an unusable AI result
    else if (
      (!req.requireTasks || (missingRequired.length === 0 && failedRequired.length === 0)) &&
      lessons.satisfied &&
      quizzes.satisfied &&
      (!req.requireFinal || finalPassed) &&
      (req.minAverageScore == null || (averageBestScore ?? 0) >= req.minAverageScore)
    ) status = "QUALIFIED";
    else if (failedRequired.length > 0 && !inFlight && required.filter((t) => !t.passed).every((t) => t.attempts > 0 && t.latestStatus === "REVISION_REQUIRED")) status = "REVISION_REQUIRED";
    else status = "IN_PROGRESS";

    out.set(studentId, {
      status,
      policy: policy
        ? {
            enabled: policy.enabled,
            requireAllRequiredTasks: req.requireTasks,
            requireLessonQuizzesPassed: req.requireQuizzes,
            requireFinalAssessment: req.requireFinal,
            requireAllRequiredLessons: req.requireLessons,
            professionalTrack: professional,
            minAverageScore: req.minAverageScore,
          }
        : null,
      configurationIssues: policy?.enabled ? req.issues : [],
      policyVersion: req.version,
      award: award ? { id: award.id, qualifiedAt: award.qualifiedAt } : null,
      brokenAwardId: award ? null : (myAwards[0]?.id ?? null),
      enrollment: enrollment ? { id: enrollment.id, status: enrollment.status, valid: enrollmentValid, evidenceValidFrom: enrollment.evidenceValidFrom } : null,
      lessons,
      tasks,
      missingRequired,
      failedRequired,
      quizzes,
      finalAssessment: { required: req.requireFinal, passed: finalPassed, attemptId: finalAttempt?.id ?? null },
      averageBestScore,
      skillBreakdown: [...skillAgg.entries()].map(([key, v]) => ({ key, title: v.title, percent: v.m ? Math.round((v.e / v.m) * 100) : 0 })),
    });
  }
  return out;
}

export async function getQualification(studentId: string, courseId: string, db: Db = prisma) {
  return (await computeQualificationForCourse(courseId, [studentId], db)).get(studentId)!;
}

/** Is this course on the strict professional track (policy enabled)? */
export async function isProfessionalCourse(courseId: string, db: Db = prisma): Promise<boolean> {
  const p = await db.courseQualificationPolicy.findUnique({ where: { courseId }, select: { enabled: true, professionalTrack: true } });
  return !!p?.enabled && p.professionalTrack;
}

/**
 * Professional track only: the final stays locked until lessons, quizzes and every mandatory task are done.
 * Returns null when nothing (else) blocks the final.
 */
export async function professionalFinalLockReason(studentId: string, courseId: string): Promise<string | null> {
  return professionalLockReasonOf(await getQualification(studentId, courseId));
}
export function professionalLockReasonOf(q: QualificationResult): string | null {
  if (q.configurationIssues.length) return "الاختبار النهائي غير متاح حاليًا: متطلبات المسار المهني غير مكتملة الإعداد.";
  if (!q.enrollment?.valid) return "التسجيل غير نشط.";
  if (!q.lessons.satisfied) return `أكمل جميع الدروس المطلوبة أولاً (متبقي ${q.lessons.total - q.lessons.completed}).`;
  if (!q.quizzes.satisfied) return `اجتز اختبارات الدروس المطلوبة أولاً (متبقي ${q.quizzes.total - q.quizzes.passed}).`;
  const open = q.tasks.filter((t) => t.isRequired && !t.passed).length;
  if (open > 0) return `اجتز جميع المهام العملية الإلزامية أولاً (متبقي ${open}).`;
  return null;
}

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

export type PolicyVersionState = {
  professional: boolean;
  configurationIssues: PolicyConfigurationIssue[];
  /** Newest approved version, or null when nothing was approved yet. */
  approvedVersion: number | null;
  /** The course as it is now is exactly what was approved. */
  matchesApproved: boolean;
};

async function policyVersionState(courseId: string, db: Db) {
  const r = await loadRequirements(courseId, db);
  const last = await db.qualificationPolicyVersion.findFirst({ where: { courseId }, orderBy: { version: "desc" } });
  const hash = sha256(JSON.stringify(r.frozen));
  const state: PolicyVersionState = {
    professional: r.professional && !!r.policy?.enabled,
    configurationIssues: r.issues,
    approvedVersion: last?.version ?? null,
    matchesApproved: last?.requirementsHash === hash,
  };
  return { state, frozen: r.frozen, hash };
}
export const getPolicyVersionState = async (courseId: string, db: Db = prisma) => (await policyVersionState(courseId, db)).state;

/**
 * Freeze the present requirements as the next numbered version. Versions are created here only, by a named person,
 * and never changed. Learners already pinned to an earlier version keep it.
 */
export async function approvePolicyVersion(courseId: string, note: string, actorId: string, req?: Request): Promise<PolicyVersionState> {
  const result = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`qualpolicy:${courseId}`}))`;
    const { state, frozen, hash } = await policyVersionState(courseId, tx);
    if (!state.professional) throw new AppError("COURSE_NOT_APPROVED", "الكورس ليس مسارًا مهنيًا مفعّلًا.", 409);
    if (state.configurationIssues.length) throw new AppError("COURSE_NOT_READY", "متطلبات المسار غير مكتملة الإعداد.", 409, state.configurationIssues);
    if (state.matchesApproved) return { state, created: false };
    const version = (state.approvedVersion ?? 0) + 1;
    await tx.qualificationPolicyVersion.create({ data: { courseId, version, requirementsHash: hash, requirementsJson: frozen as unknown as Prisma.InputJsonValue, approvedById: actorId, approvalNote: note } });
    return { state: { ...state, approvedVersion: version, matchesApproved: true }, created: true };
  }, { timeout: 30_000, maxWait: 15_000 });
  if (result.created) await writeAuditLog({ actorId, action: "QUALIFICATION_POLICY_VERSION_APPROVED", entityType: "Course", entityId: courseId, severity: "WARNING", metadata: { version: result.state.approvedVersion, note }, req });
  return result.state;
}

/** Rules for repeating assessments and tasks. Null for ordinary courses, which keep their existing behaviour. */
export async function professionalAttemptRules(studentId: string, courseId: string, db: Db = prisma): Promise<{ since: Date | null; cooldownHours: number } | null> {
  const policy = await db.courseQualificationPolicy.findUnique({ where: { courseId }, select: { enabled: true, professionalTrack: true, retryCooldownHours: true } });
  if (!policy?.enabled || !policy.professionalTrack) return null;
  const e = await db.enrollment.findUnique({ where: { studentId_courseId: { studentId, courseId } }, select: { evidenceValidFrom: true } });
  return { since: e?.evidenceValidFrom ?? null, cooldownHours: policy.retryCooldownHours };
}

export async function upsertPolicyAdmin(
  courseId: string,
  input: {
    enabled: boolean;
    requireAllRequiredTasks: boolean;
    requireLessonQuizzesPassed: boolean;
    requireFinalAssessment: boolean;
    requireAllRequiredLessons?: boolean;
    professionalTrack?: boolean;
    minLessonCoveragePercent?: number;
    retryCooldownHours?: number;
    minAverageScore: number | null;
    notes?: string | null;
  },
  actorId: string,
  req: Request,
) {
  const course = await prisma.course.findUnique({ where: { id: courseId }, select: { id: true } });
  if (!course) throw new AppError("NOT_FOUND", "الكورس غير موجود.", 404);
  const before = await prisma.courseQualificationPolicy.findUnique({ where: { courseId } });
  const p = await prisma.courseQualificationPolicy.upsert({
    where: { courseId },
    create: { courseId, ...input, updatedById: actorId },
    update: { ...input, updatedById: actorId },
  });
  await writeAuditLog({ actorId, action: "QUALIFICATION_POLICY_CHANGED", entityType: "Course", entityId: courseId, beforeJson: (before ?? undefined) as unknown as Prisma.JsonObject, afterJson: p as unknown as Prisma.JsonObject, req });
  await syncAutomaticQualificationSafe(courseId);
  return p;
}

const TRANSITION_TYPES = ["QUALIFICATION_ACHIEVED", "QUALIFICATION_LOST"];

/** Runs after every sync for the same students (integration snapshots). Registered at startup, never throws. */
type SyncListener = (courseId: string, studentIds: string[]) => Promise<void>;
let syncListener: SyncListener | null = null;
export function setQualificationSyncListener(fn: SyncListener | null) {
  syncListener = fn;
}

type Transition = { kind: "qualified" | "lost"; status: QualificationStatus };

/**
 * Bring the recorded state of one student in line with the evidence, inside the caller's transaction: the award of a
 * pinned learner, and exactly one learning event per change into or out of QUALIFIED. Safe to call repeatedly.
 */
export async function settleQualificationInTx(tx: Db, studentId: string, courseId: string): Promise<{ result: QualificationResult; change: Transition | null }> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`qual:${studentId}:${courseId}`}))`;
  const q = await getQualification(studentId, courseId, tx);
  const last = await tx.learningEvent.findFirst({
    where: { studentId, courseId, type: { in: TRANSITION_TYPES } },
    orderBy: { receivedAt: "desc" },
    select: { type: true, receivedAt: true },
  });
  const wasQualified = last?.type === "QUALIFICATION_ACHIEVED";
  if (q.brokenAwardId) await tx.qualificationAward.updateMany({ where: { studentId, courseId, policyVersion: q.policyVersion!, revokedAt: null }, data: { revokedAt: new Date(), revokeReason: q.status === "REVOKED" ? "ENROLLMENT_REVOKED" : "EVIDENCE_NO_LONGER_VALID" } });
  if (q.status === "QUALIFIED" && q.policyVersion != null && !q.award) {
    const evidence: AwardEvidence = {
      tasks: q.tasks.filter((t) => t.isRequired).map((t) => ({ assignmentId: t.assignmentId, submissionId: t.passingSubmissionId! })),
      finalAttemptId: q.finalAssessment.attemptId,
    };
    // Someone who already qualified before being pinned keeps the original date.
    const since = q.enrollment?.evidenceValidFrom;
    const qualifiedAt = wasQualified && !q.brokenAwardId && (!since || last.receivedAt > since) ? last.receivedAt : new Date();
    const a = await tx.qualificationAward.create({ data: { studentId, courseId, policyVersion: q.policyVersion, qualifiedAt, evidenceJson: evidence } });
    q.award = { id: a.id, qualifiedAt };
  }
  if ((q.status === "QUALIFIED") === wasQualified) return { result: q, change: null };
  const kind = wasQualified ? "lost" : "qualified";
  await tx.learningEvent.create({
    data: { studentId, courseId, type: wasQualified ? "QUALIFICATION_LOST" : "QUALIFICATION_ACHIEVED", source: "SERVER", metadata: { automatic: true, status: q.status, averageBestScore: q.averageBestScore } },
  });
  return { result: q, change: { kind, status: q.status } };
}

/** Audit and notification of a committed change. */
export async function announceTransition(studentId: string, courseId: string, change: Transition): Promise<void> {
  await writeAuditLog({
    action: change.kind === "qualified" ? "QUALIFICATION_AUTO_QUALIFIED" : "QUALIFICATION_AUTO_REVOKED",
    entityType: "Course",
    entityId: courseId,
    metadata: { studentId, courseId, status: change.status, automatic: true },
  });
  if (change.kind !== "qualified") return;
  const course = await prisma.course.findUnique({ where: { id: courseId }, select: { title: true, slug: true } });
  await createNotification({
    userId: studentId,
    type: "SYSTEM",
    title: "تهانينا! أصبحت مؤهَّلًا عمليًا",
    body: `اجتزت جميع المهام العملية المطلوبة في «${course?.title ?? "الكورس"}». تأهيلك العملي مُعتمد تلقائيًا.`,
    actionUrl: course ? `/learn/${course.slug}` : null,
    metadata: { kind: "PRACTICAL_QUALIFIED", courseId },
  }).catch((e) => console.error("[qualification] notify failed", e instanceof Error ? e.message : e));
}

/**
 * Automatic qualification transitions for some or all students of a course. Qualification itself is always computed
 * live; see settleQualificationInTx for what is recorded. Never touches certificates.
 */
export async function syncAutomaticQualification(courseId: string, studentIds?: string[]): Promise<{ qualified: string[]; lost: string[] }> {
  // Every enrollment, including COMPLETED (passed the final) and REVOKED (must lose qualification).
  const ids = studentIds ?? (await prisma.enrollment.findMany({ where: { courseId }, select: { studentId: true } })).map((e) => e.studentId);
  const result = { qualified: [] as string[], lost: [] as string[] };
  if (!ids.length) return result;
  const [computed, lastEvents] = await Promise.all([
    computeQualificationForCourse(courseId, ids),
    prisma.learningEvent.findMany({
      where: { courseId, studentId: { in: ids }, type: { in: TRANSITION_TYPES } },
      orderBy: { receivedAt: "desc" },
      distinct: ["studentId"],
      select: { studentId: true, type: true },
    }),
  ]);
  const wasQualified = new Set(lastEvents.filter((e) => e.type === "QUALIFICATION_ACHIEVED").map((e) => e.studentId));
  for (const studentId of ids) {
    const q = computed.get(studentId)!;
    const awardPending = q.brokenAwardId || (q.status === "QUALIFIED" && q.policyVersion != null && !q.award);
    if ((q.status === "QUALIFIED") === wasQualified.has(studentId) && !awardPending) continue;
    const { change } = await prisma.$transaction((tx) => settleQualificationInTx(tx, studentId, courseId), { timeout: 30_000, maxWait: 15_000 });
    if (!change) continue;
    result[change.kind].push(studentId);
    await announceTransition(studentId, courseId, change);
  }
  return result;
}

/** Best-effort wrapper for hooks: qualification sync must never break the action that triggered it. */
export async function syncAutomaticQualificationSafe(courseId: string, studentIds?: string[]): Promise<void> {
  try {
    await syncAutomaticQualification(courseId, studentIds);
  } catch (e) {
    console.error("[qualification] sync failed", e instanceof Error ? e.message : e);
  }
  try {
    if (syncListener) await syncListener(courseId, studentIds ?? (await prisma.enrollment.findMany({ where: { courseId }, select: { studentId: true } })).map((e) => e.studentId));
  } catch (e) {
    console.error("[qualification] integration snapshot failed", e instanceof Error ? e.message : e);
  }
}

/** Periodic safety net: catches enrollment or content changes made by code paths without a direct hook. */
export async function reconcileQualifications(): Promise<number> {
  const policies = await prisma.courseQualificationPolicy.findMany({ select: { courseId: true } });
  for (const p of policies) await syncAutomaticQualificationSafe(p.courseId);
  return policies.length;
}
