import {
  AssessmentAttemptStatus,
  AssessmentScope,
  EnrollmentStatus,
  PracticalAssignmentStatus,
  PracticalSubmissionStatus,
  type Prisma,
} from "@prisma/client";
import type { QualificationStatus } from "@studyhouse/shared";
import type { Request } from "express";

import { AppError } from "../lib/AppError.js";
import { prisma } from "../lib/prisma.js";
import { writeAuditLog } from "./audit.service.js";
import { createNotification } from "./notification.service.js";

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
  skills: { key: string; title: string; earned: number; max: number }[];
};

export type QualificationResult = {
  /** Fully automatic: derived from evaluations and the course policy on every read. */
  status: QualificationStatus;
  policy: {
    enabled: boolean;
    requireAllRequiredTasks: boolean;
    requireLessonQuizzesPassed: boolean;
    requireFinalAssessment: boolean;
    minAverageScore: number | null;
  } | null;
  tasks: TaskEvidence[];
  missingRequired: string[];
  failedRequired: string[];
  quizzes: { total: number; passed: number; satisfied: boolean };
  finalAssessment: { required: boolean; passed: boolean };
  averageBestScore: number | null;
  skillBreakdown: { key: string; title: string; percent: number }[];
};

/**
 * Derive qualification for many students of one course in a fixed number of queries.
 */
export async function computeQualificationForCourse(courseId: string, studentIds: string[]): Promise<Map<string, QualificationResult>> {
  const [policy, assignments, submissions, quizAssessments, quizAttempts, enrollments] = await Promise.all([
    prisma.courseQualificationPolicy.findUnique({ where: { courseId } }),
    prisma.practicalAssignment.findMany({
      where: { courseId, status: PracticalAssignmentStatus.PUBLISHED, qualificationRelevant: true },
      select: { id: true, title: true, isRequired: true, lesson: { select: { title: true } } },
      orderBy: { sortOrder: "asc" },
    }),
    prisma.practicalSubmission.findMany({
      where: { courseId, studentId: { in: studentIds } },
      select: { assignmentId: true, studentId: true, attemptNo: true, status: true, finalScore: true, evaluations: { orderBy: { createdAt: "desc" }, take: 1, select: { resultJson: true } } },
      orderBy: { attemptNo: "asc" },
    }),
    prisma.assessment.findMany({ where: { courseId, scope: AssessmentScope.LESSON_QUIZ, isEnabled: true }, select: { id: true } }),
    prisma.assessmentAttempt.findMany({
      where: { courseId, studentId: { in: studentIds }, status: AssessmentAttemptStatus.PASSED },
      select: { assessmentId: true, studentId: true },
    }),
    prisma.enrollment.findMany({ where: { courseId, studentId: { in: studentIds } }, select: { studentId: true, courseFinalPassedAt: true } }),
  ]);

  const out = new Map<string, QualificationResult>();
  for (const studentId of studentIds) {
    const subs = submissions.filter((s) => s.studentId === studentId);
    const tasks: TaskEvidence[] = assignments.map((a) => {
      const mine = subs.filter((s) => s.assignmentId === a.id);
      const scored = mine.filter((s) => s.finalScore != null);
      const latest = mine[mine.length - 1] ?? null;
      const best = scored.reduce<(typeof scored)[number] | null>((b, s) => (b == null || (s.finalScore ?? 0) > (b.finalScore ?? 0) ? s : b), null);
      const bestCriteria = (best?.evaluations[0]?.resultJson as { criteria?: { key: string; title: string; earnedPoints: number; maxPoints: number }[] } | undefined)?.criteria ?? [];
      return {
        assignmentId: a.id,
        title: a.title,
        lessonTitle: a.lesson.title,
        isRequired: a.isRequired,
        attempts: mine.filter((s) => s.status !== PracticalSubmissionStatus.PROCESSING_FAILED).length,
        bestScore: best?.finalScore ?? null,
        latestScore: latest?.finalScore ?? null,
        latestStatus: latest?.status ?? null,
        passed: mine.some((s) => s.status === PracticalSubmissionStatus.PASSED),
        skills: bestCriteria.map((c) => ({ key: c.key, title: c.title, earned: c.earnedPoints, max: c.maxPoints })),
      };
    });
    const required = tasks.filter((t) => t.isRequired);
    const missingRequired = required.filter((t) => t.attempts === 0).map((t) => t.title);
    const failedRequired = required.filter((t) => t.attempts > 0 && !t.passed).map((t) => t.title);
    const passedQuizIds = new Set(quizAttempts.filter((q) => q.studentId === studentId).map((q) => q.assessmentId));
    const quizzes = {
      total: quizAssessments.length,
      passed: quizAssessments.filter((q) => passedQuizIds.has(q.id)).length,
      satisfied: !policy?.requireLessonQuizzesPassed || quizAssessments.every((q) => passedQuizIds.has(q.id)),
    };
    const finalPassed = !!enrollments.find((e) => e.studentId === studentId)?.courseFinalPassedAt;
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
    const anyActivity = subs.length > 0;
    const inFlight = subs.some((s) => (["QUEUED", "EVALUATING", "UPLOADED"] as string[]).includes(s.status));
    const manual = subs.some((s) => s.status === PracticalSubmissionStatus.MANUAL_REVIEW_REQUIRED);
    if (!policy?.enabled || assignments.length === 0) status = "NOT_CONFIGURED";
    else if (!anyActivity && !quizzes.passed) status = "NOT_STARTED";
    else if (manual) status = "MANUAL_REVIEW_REQUIRED"; // exceptional human review of an unusable AI result
    else if (
      (!policy.requireAllRequiredTasks || (missingRequired.length === 0 && failedRequired.length === 0)) &&
      quizzes.satisfied &&
      (!policy.requireFinalAssessment || finalPassed) &&
      (policy.minAverageScore == null || (averageBestScore ?? 0) >= policy.minAverageScore)
    ) status = "QUALIFIED";
    else if (failedRequired.length > 0 && !inFlight && required.filter((t) => !t.passed).every((t) => t.attempts > 0 && t.latestStatus === "REVISION_REQUIRED")) status = "REVISION_REQUIRED";
    else status = "IN_PROGRESS";

    out.set(studentId, {
      status,
      policy: policy
        ? {
            enabled: policy.enabled,
            requireAllRequiredTasks: policy.requireAllRequiredTasks,
            requireLessonQuizzesPassed: policy.requireLessonQuizzesPassed,
            requireFinalAssessment: policy.requireFinalAssessment,
            minAverageScore: policy.minAverageScore,
          }
        : null,
      tasks,
      missingRequired,
      failedRequired,
      quizzes,
      finalAssessment: { required: !!policy?.requireFinalAssessment, passed: finalPassed },
      averageBestScore,
      skillBreakdown: [...skillAgg.entries()].map(([key, v]) => ({ key, title: v.title, percent: v.m ? Math.round((v.e / v.m) * 100) : 0 })),
    });
  }
  return out;
}

export async function getQualification(studentId: string, courseId: string) {
  return (await computeQualificationForCourse(courseId, [studentId])).get(studentId)!;
}

export async function upsertPolicyAdmin(
  courseId: string,
  input: { enabled: boolean; requireAllRequiredTasks: boolean; requireLessonQuizzesPassed: boolean; requireFinalAssessment: boolean; minAverageScore: number | null; notes?: string | null },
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

/**
 * Automatic qualification transitions. Qualification itself is always computed live; this records each
 * change into or out of QUALIFIED exactly once (learning event + audit log), and notifies the student when
 * they qualify. Serialized per student/course with an advisory lock so concurrent evaluations cannot
 * double-notify. Safe to call repeatedly. Never touches certificates.
 */
export async function syncAutomaticQualification(courseId: string, studentIds?: string[]): Promise<{ qualified: string[]; lost: string[] }> {
  const ids =
    studentIds ??
    (await prisma.enrollment.findMany({ where: { courseId, status: EnrollmentStatus.ACTIVE }, select: { studentId: true } })).map((e) => e.studentId);
  const result = { qualified: [] as string[], lost: [] as string[] };
  if (!ids.length) return result;
  const computed = await computeQualificationForCourse(courseId, ids);
  const course = await prisma.course.findUnique({ where: { id: courseId }, select: { title: true, slug: true } });
  for (const studentId of ids) {
    const q = computed.get(studentId)!;
    const change = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`qual:${studentId}:${courseId}`}))`;
      const last = await tx.learningEvent.findFirst({
        where: { studentId, courseId, type: { in: ["QUALIFICATION_ACHIEVED", "QUALIFICATION_LOST"] } },
        orderBy: { receivedAt: "desc" },
        select: { type: true },
      });
      const isQualified = last?.type === "QUALIFICATION_ACHIEVED";
      if (q.status === "QUALIFIED" && !isQualified) {
        await tx.learningEvent.create({ data: { studentId, courseId, type: "QUALIFICATION_ACHIEVED", source: "SERVER", metadata: { automatic: true, averageBestScore: q.averageBestScore } } });
        return "qualified" as const;
      }
      if (q.status !== "QUALIFIED" && isQualified) {
        await tx.learningEvent.create({ data: { studentId, courseId, type: "QUALIFICATION_LOST", source: "SERVER", metadata: { automatic: true, status: q.status } } });
        return "lost" as const;
      }
      return null;
    });
    if (!change) continue;
    result[change].push(studentId);
    await writeAuditLog({
      action: change === "qualified" ? "QUALIFICATION_AUTO_QUALIFIED" : "QUALIFICATION_AUTO_REVOKED",
      entityType: "Course",
      entityId: courseId,
      metadata: { studentId, courseId, status: q.status, automatic: true },
    });
    if (change === "qualified") {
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
export function syncAutomaticQualificationSafe(courseId: string, studentIds?: string[]): Promise<void> {
  return syncAutomaticQualification(courseId, studentIds).then(
    () => undefined,
    (e) => console.error("[qualification] sync failed", e instanceof Error ? e.message : e),
  );
}
