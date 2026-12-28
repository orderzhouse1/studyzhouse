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
  skills: { key: string; title: string; earned: number; max: number }[];
};

/** Reasons a professional track cannot qualify anyone yet (fails closed). */
export type PolicyConfigurationIssue = "NO_REQUIRED_LESSONS" | "NO_REQUIRED_TASKS" | "TASK_WITHOUT_AI_GRADING" | "NO_AUTO_GRADED_FINAL";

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
  enrollment: { id: string; status: EnrollmentStatus; valid: boolean } | null;
  lessons: { required: boolean; total: number; completed: number; satisfied: boolean };
  tasks: TaskEvidence[];
  missingRequired: string[];
  failedRequired: string[];
  quizzes: { total: number; passed: number; satisfied: boolean };
  finalAssessment: { required: boolean; passed: boolean };
  averageBestScore: number | null;
  skillBreakdown: { key: string; title: string; percent: number }[];
};

/** Passing the auto-graded final moves an enrollment to COMPLETED, so both are valid. REVOKED never is. */
export function isValidEnrollmentStatus(status: EnrollmentStatus): boolean {
  return status === EnrollmentStatus.ACTIVE || status === EnrollmentStatus.COMPLETED;
}

/** Everything that defines a course's requirements, loaded once per computation. */
async function loadRequirements(courseId: string, db: Db) {
  const [policy, assignments, quizAssessments, finals, requiredLessons] = await Promise.all([
    db.courseQualificationPolicy.findUnique({ where: { courseId } }),
    db.practicalAssignment.findMany({
      where: { courseId, status: PracticalAssignmentStatus.PUBLISHED, qualificationRelevant: true },
      select: { id: true, title: true, isRequired: true, aiEnabled: true, passThreshold: true, publishedVersionId: true, lesson: { select: { title: true } } },
      orderBy: { sortOrder: "asc" },
    }),
    db.assessment.findMany({ where: { courseId, scope: AssessmentScope.LESSON_QUIZ, isEnabled: true }, select: { id: true } }),
    db.assessment.findMany({
      where: { courseId, scope: AssessmentScope.COURSE_FINAL },
      select: { id: true, isEnabled: true, deliveryMode: true, passingScore: true, maxAttempts: true, questions: { where: { isActive: true }, orderBy: { id: "asc" }, select: { id: true, points: true, questionText: true, choices: { orderBy: { id: "asc" }, select: { id: true, choiceText: true, isCorrect: true } } } } },
    }),
    db.lesson.findMany({ where: { courseId, status: LessonStatus.PUBLISHED, isRequired: true }, select: { id: true }, orderBy: { id: "asc" } }),
  ]);
  const professional = !!policy?.professionalTrack;
  const autoFinal = finals.find((f) => f.isEnabled && f.deliveryMode === AssessmentDeliveryMode.QUIZ && f.questions.length > 0) ?? null;
  const issues: PolicyConfigurationIssue[] = [];
  if (professional) {
    const required = assignments.filter((a) => a.isRequired);
    if (!requiredLessons.length) issues.push("NO_REQUIRED_LESSONS");
    if (!required.length) issues.push("NO_REQUIRED_TASKS");
    if (required.some((a) => !a.aiEnabled)) issues.push("TASK_WITHOUT_AI_GRADING");
    if (!autoFinal) issues.push("NO_AUTO_GRADED_FINAL");
  }
  return {
    policy,
    professional,
    assignments,
    quizAssessments,
    finalIds: finals.map((f) => f.id),
    autoFinal,
    requiredLessonIds: requiredLessons.map((l) => l.id),
    issues,
    // A professional track always requires everything, whatever the individual switches say.
    requireTasks: professional || !!policy?.requireAllRequiredTasks,
    requireLessons: professional || !!policy?.requireAllRequiredLessons,
    requireFinal: professional || !!policy?.requireFinalAssessment,
  };
}
type Requirements = Awaited<ReturnType<typeof loadRequirements>>;

/**
 * Derive qualification for many students of one course in a fixed number of queries.
 */
export async function computeQualificationForCourse(courseId: string, studentIds: string[], db: Db = prisma, preloaded?: Requirements): Promise<Map<string, QualificationResult>> {
  const req = preloaded ?? (await loadRequirements(courseId, db));
  const { policy, professional, assignments, quizAssessments } = req;
  const [submissions, passedAttempts, passedFinalSubmissions, enrollments, lessonProgress] = await Promise.all([
    db.practicalSubmission.findMany({
      where: { courseId, studentId: { in: studentIds } },
      select: {
        assignmentId: true,
        studentId: true,
        attemptNo: true,
        status: true,
        finalScore: true,
        version: { select: { passThreshold: true } },
        evaluations: { orderBy: { createdAt: "desc" }, take: 1, select: { resultJson: true, isMock: true, passed: true, needsManualReview: true, totalScore: true } },
        reviews: { orderBy: { createdAt: "desc" }, take: 1, select: { newStatus: true } },
      },
      orderBy: { attemptNo: "asc" },
    }),
    db.assessmentAttempt.findMany({
      where: { courseId, studentId: { in: studentIds }, status: AssessmentAttemptStatus.PASSED },
      select: { assessmentId: true, studentId: true, gradingSource: true },
    }),
    // Staff-reviewed PDF finals: accepted for ordinary courses only.
    professional || !req.finalIds.length
      ? Promise.resolve([] as { studentId: string }[])
      : db.assessmentSubmission.findMany({
          where: { assessmentId: { in: req.finalIds }, studentId: { in: studentIds }, reviewStatus: AssessmentSubmissionReviewStatus.PASSED },
          select: { studentId: true },
        }),
    db.enrollment.findMany({ where: { courseId, studentId: { in: studentIds } }, select: { id: true, studentId: true, status: true, courseFinalPassedAt: true } }),
    req.requiredLessonIds.length
      ? db.lessonProgress.findMany({ where: { studentId: { in: studentIds }, lessonId: { in: req.requiredLessonIds }, isCompleted: true }, select: { studentId: true, lessonId: true, enrollmentId: true } })
      : Promise.resolve([] as { studentId: string; lessonId: string; enrollmentId: string }[]),
  ]);
  const mockAllowed = mockEvidenceAllowed();

  const out = new Map<string, QualificationResult>();
  for (const studentId of studentIds) {
    const enrollment = enrollments.find((e) => e.studentId === studentId) ?? null;
    const subs = submissions.filter((s) => s.studentId === studentId);
    const tasks: TaskEvidence[] = assignments.map((a) => {
      const mine = subs.filter((s) => s.assignmentId === a.id);
      // Mock scores never contribute to a qualification average unless explicitly allowed in a test environment.
      const scored = mine.filter((s) => s.finalScore != null && (mockAllowed || s.reviews.length > 0 || !s.evaluations[0]?.isMock));
      const latest = mine[mine.length - 1] ?? null;
      const best = scored.reduce<(typeof scored)[number] | null>((b, s) => (b == null || (s.finalScore ?? 0) > (b.finalScore ?? 0) ? s : b), null);
      const bestCriteria = (best?.evaluations[0]?.resultJson as { criteria?: { key: string; title: string; earnedPoints: number; maxPoints: number }[] } | undefined)?.criteria ?? [];
      const passing = mine.filter((s) => isPracticalPassEvidence(s, { professional, mockAllowed }));
      return {
        assignmentId: a.id,
        title: a.title,
        lessonTitle: a.lesson.title,
        isRequired: a.isRequired,
        attempts: mine.filter((s) => !UNCOUNTED_SUBMISSION_STATUSES.includes(s.status)).length,
        bestScore: best?.finalScore ?? null,
        latestScore: latest?.finalScore ?? null,
        latestStatus: latest?.status ?? null,
        passed: passing.length > 0,
        mockEvidence: passing.length > 0 && passing.every((s) => !!s.evaluations[0]?.isMock),
        skills: bestCriteria.map((c) => ({ key: c.key, title: c.title, earned: c.earnedPoints, max: c.maxPoints })),
      };
    });
    const required = tasks.filter((t) => t.isRequired);
    const missingRequired = required.filter((t) => t.attempts === 0).map((t) => t.title);
    const failedRequired = required.filter((t) => t.attempts > 0 && !t.passed).map((t) => t.title);

    const passedMine = passedAttempts.filter((q) => q.studentId === studentId && (!professional || q.gradingSource === AssessmentGradingSource.AUTO));
    const passedIds = new Set(passedMine.map((q) => q.assessmentId));
    const quizzes = {
      total: quizAssessments.length,
      passed: quizAssessments.filter((q) => passedIds.has(q.id)).length,
      satisfied: !policy?.requireLessonQuizzesPassed || quizAssessments.every((q) => passedIds.has(q.id)),
    };
    const finalPassed = professional
      ? !!req.autoFinal && passedIds.has(req.autoFinal.id)
      : !!enrollment?.courseFinalPassedAt || passedFinalSubmissions.some((s) => s.studentId === studentId);
    const completedLessons = enrollment ? lessonProgress.filter((p) => p.enrollmentId === enrollment.id).length : 0;
    const lessons = {
      required: req.requireLessons,
      total: req.requiredLessonIds.length,
      completed: completedLessons,
      satisfied: !req.requireLessons || completedLessons >= req.requiredLessonIds.length,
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
    if (!policy?.enabled || assignments.length === 0 || req.issues.length > 0) status = "NOT_CONFIGURED";
    else if (enrollment && !isValidEnrollmentStatus(enrollment.status)) status = "REVOKED";
    else if (!enrollment || !anyActivity) status = "NOT_STARTED";
    else if (manual) status = "MANUAL_REVIEW_REQUIRED"; // exceptional human review of an unusable AI result
    else if (
      (!req.requireTasks || (missingRequired.length === 0 && failedRequired.length === 0)) &&
      lessons.satisfied &&
      quizzes.satisfied &&
      (!req.requireFinal || finalPassed) &&
      (policy.minAverageScore == null || (averageBestScore ?? 0) >= policy.minAverageScore)
    ) status = "QUALIFIED";
    else if (failedRequired.length > 0 && !inFlight && required.filter((t) => !t.passed).every((t) => t.attempts > 0 && t.latestStatus === "REVISION_REQUIRED")) status = "REVISION_REQUIRED";
    else status = "IN_PROGRESS";

    out.set(studentId, {
      status,
      policy: policy
        ? {
            enabled: policy.enabled,
            requireAllRequiredTasks: req.requireTasks,
            requireLessonQuizzesPassed: policy.requireLessonQuizzesPassed,
            requireFinalAssessment: req.requireFinal,
            requireAllRequiredLessons: req.requireLessons,
            professionalTrack: professional,
            minAverageScore: policy.minAverageScore,
          }
        : null,
      configurationIssues: policy?.enabled ? req.issues : [],
      enrollment: enrollment ? { id: enrollment.id, status: enrollment.status, valid: isValidEnrollmentStatus(enrollment.status) } : null,
      lessons,
      tasks,
      missingRequired,
      failedRequired,
      quizzes,
      finalAssessment: { required: req.requireFinal, passed: finalPassed },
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

/**
 * Immutable numbered snapshot of a professional track's requirements. A new version is recorded only when the
 * requirements really change (flags, required lessons, mandatory tasks and their published version, final exam).
 */
export async function ensurePolicyVersion(courseId: string, tx: Db): Promise<number | null> {
  const r = await loadRequirements(courseId, tx);
  if (!r.professional || !r.policy?.enabled) {
    const last = await tx.qualificationPolicyVersion.findFirst({ where: { courseId }, orderBy: { version: "desc" }, select: { version: true } });
    return last?.version ?? null;
  }
  const requirements = {
    requireLessonQuizzesPassed: r.policy.requireLessonQuizzesPassed,
    minAverageScore: r.policy.minAverageScore,
    requiredLessonIds: r.requiredLessonIds,
    lessonQuizIds: r.policy.requireLessonQuizzesPassed ? r.quizAssessments.map((q) => q.id).sort() : [],
    requiredTasks: r.assignments.filter((a) => a.isRequired).map((a) => ({ id: a.id, versionId: a.publishedVersionId, passThreshold: a.passThreshold })).sort((a, b) => a.id.localeCompare(b.id)),
    finalAssessment: r.autoFinal
      ? { id: r.autoFinal.id, passingScore: r.autoFinal.passingScore, maxAttempts: r.autoFinal.maxAttempts, questionCount: r.autoFinal.questions.length, questionsHash: sha256(JSON.stringify(r.autoFinal.questions)) }
      : null,
  };
  const requirementsHash = sha256(JSON.stringify(requirements));
  const latest = () => tx.qualificationPolicyVersion.findFirst({ where: { courseId }, orderBy: { version: "desc" } });
  let last = await latest();
  if (last?.requirementsHash === requirementsHash) return last.version;
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`qualpolicy:${courseId}`}))`;
  last = await latest();
  if (last?.requirementsHash === requirementsHash) return last.version;
  const created = await tx.qualificationPolicyVersion.create({ data: { courseId, version: (last?.version ?? 0) + 1, requirementsHash, requirementsJson: requirements } });
  return created.version;
}
const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

export async function upsertPolicyAdmin(
  courseId: string,
  input: {
    enabled: boolean;
    requireAllRequiredTasks: boolean;
    requireLessonQuizzesPassed: boolean;
    requireFinalAssessment: boolean;
    requireAllRequiredLessons?: boolean;
    professionalTrack?: boolean;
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

/**
 * Automatic qualification transitions. Qualification itself is always computed live; this records each
 * change into or out of QUALIFIED exactly once (learning event + audit log), and notifies the student when
 * they qualify. Serialized per student/course with an advisory lock, and recomputed inside it, so concurrent
 * triggers can neither double-notify nor record a stale result. Safe to call repeatedly. Never touches certificates.
 */
export async function syncAutomaticQualification(courseId: string, studentIds?: string[]): Promise<{ qualified: string[]; lost: string[] }> {
  // Every enrollment, including COMPLETED (passed the final) and REVOKED (must lose qualification).
  const ids = studentIds ?? (await prisma.enrollment.findMany({ where: { courseId }, select: { studentId: true } })).map((e) => e.studentId);
  const result = { qualified: [] as string[], lost: [] as string[] };
  if (!ids.length) return result;
  const [computed, lastEvents, course] = await Promise.all([
    computeQualificationForCourse(courseId, ids),
    prisma.learningEvent.findMany({
      where: { courseId, studentId: { in: ids }, type: { in: TRANSITION_TYPES } },
      orderBy: { receivedAt: "desc" },
      distinct: ["studentId"],
      select: { studentId: true, type: true },
    }),
    prisma.course.findUnique({ where: { id: courseId }, select: { title: true, slug: true } }),
  ]);
  const wasQualified = new Set(lastEvents.filter((e) => e.type === "QUALIFICATION_ACHIEVED").map((e) => e.studentId));
  for (const studentId of ids) {
    if ((computed.get(studentId)!.status === "QUALIFIED") === wasQualified.has(studentId)) continue;
    const change = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`qual:${studentId}:${courseId}`}))`;
      const q = (await computeQualificationForCourse(courseId, [studentId], tx)).get(studentId)!;
      const last = await tx.learningEvent.findFirst({
        where: { studentId, courseId, type: { in: TRANSITION_TYPES } },
        orderBy: { receivedAt: "desc" },
        select: { type: true },
      });
      const isQualified = last?.type === "QUALIFICATION_ACHIEVED";
      if (q.status === "QUALIFIED" && !isQualified) {
        await tx.learningEvent.create({ data: { studentId, courseId, type: "QUALIFICATION_ACHIEVED", source: "SERVER", metadata: { automatic: true, averageBestScore: q.averageBestScore } } });
        return { kind: "qualified" as const, status: q.status };
      }
      if (q.status !== "QUALIFIED" && isQualified) {
        await tx.learningEvent.create({ data: { studentId, courseId, type: "QUALIFICATION_LOST", source: "SERVER", metadata: { automatic: true, status: q.status } } });
        return { kind: "lost" as const, status: q.status };
      }
      return null;
    }, { timeout: 30_000, maxWait: 15_000 });
    if (!change) continue;
    result[change.kind].push(studentId);
    await writeAuditLog({
      action: change.kind === "qualified" ? "QUALIFICATION_AUTO_QUALIFIED" : "QUALIFICATION_AUTO_REVOKED",
      entityType: "Course",
      entityId: courseId,
      metadata: { studentId, courseId, status: change.status, automatic: true },
    });
    if (change.kind === "qualified") {
      await createNotification({
        userId: studentId,
        type: "SYSTEM",
        title: "تهانينا! أصبحت مؤهَّلًا عمليًا",
        body: `اجتزت جميع المهام العملية المطلوبة في «${course?.title ?? "الكورس"}». تأهيلك العملي مُعتمد تلقائيًا.`,
        actionUrl: course ? `/learn/${course.slug}` : null,
        metadata: { kind: "PRACTICAL_QUALIFIED", courseId },
      }).catch((e) => console.error("[qualification] notify failed", e instanceof Error ? e.message : e));
    }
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
