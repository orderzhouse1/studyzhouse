import {
  AssessmentAttemptStatus,
  AssessmentScope,
  AuditLogSeverity,
  LearningEventSource,
  PracticalAssignmentStatus,
  PracticalSubmissionStatus,
  type Prisma,
} from "@prisma/client";
import type { QualificationStatus } from "@studyhouse/shared";
import type { Request } from "express";

import { AppError } from "../lib/AppError.js";
import { prisma } from "../lib/prisma.js";
import { writeAuditLog } from "./audit.service.js";
import { recordServerLearningEvent } from "./learningTelemetry.service.js";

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
  status: QualificationStatus;
  derivedStatus: QualificationStatus;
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
  latestDecision: { status: string; reason: string; reviewerId: string; createdAt: Date } | null;
};

/**
 * Derive qualification for many students of one course in a fixed number of queries.
 */
export async function computeQualificationForCourse(courseId: string, studentIds: string[]): Promise<Map<string, QualificationResult>> {
  const [policy, assignments, submissions, quizAssessments, quizAttempts, enrollments, decisions] = await Promise.all([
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
    prisma.qualificationDecision.findMany({ where: { courseId, studentId: { in: studentIds } }, orderBy: { createdAt: "desc" } }),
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

    let derived: QualificationStatus;
    const anyActivity = subs.length > 0;
    const inFlight = subs.some((s) => (["QUEUED", "EVALUATING", "UPLOADED"] as string[]).includes(s.status));
    const manual = subs.some((s) => s.status === PracticalSubmissionStatus.MANUAL_REVIEW_REQUIRED);
    if (!policy?.enabled || assignments.length === 0) derived = "NOT_CONFIGURED";
    else if (!anyActivity && !quizzes.passed) derived = "NOT_STARTED";
    else if (manual) derived = "MANUAL_REVIEW_REQUIRED";
    else if (
      (!policy.requireAllRequiredTasks || (missingRequired.length === 0 && failedRequired.length === 0)) &&
      quizzes.satisfied &&
      (!policy.requireFinalAssessment || finalPassed) &&
      (policy.minAverageScore == null || (averageBestScore ?? 0) >= policy.minAverageScore)
    ) derived = "REQUIREMENTS_MET";
    else if (failedRequired.length > 0 && !inFlight && required.filter((t) => !t.passed).every((t) => t.attempts > 0 && t.latestStatus === "REVISION_REQUIRED")) derived = "REVISION_REQUIRED";
    else derived = "IN_PROGRESS";

    // An audited QUALIFIED decision only applies when requirements are currently met.
    const latestDecision = decisions.find((d) => d.studentId === studentId) ?? null;
    let status: QualificationStatus = derived;
    if (latestDecision?.status === "QUALIFIED" && derived === "REQUIREMENTS_MET") status = "QUALIFIED";
    else if (latestDecision && latestDecision.status !== "QUALIFIED" && derived !== "NOT_CONFIGURED") status = latestDecision.status as QualificationStatus;

    out.set(studentId, {
      status,
      derivedStatus: derived,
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
      latestDecision: latestDecision ? { status: latestDecision.status, reason: latestDecision.reason, reviewerId: latestDecision.reviewerId, createdAt: latestDecision.createdAt } : null,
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
  return p;
}

/** Audited manual decision. QUALIFIED is only allowed when requirements are met. */
export async function recordDecisionAdmin(
  studentId: string,
  courseId: string,
  status: "QUALIFIED" | "MANUAL_REVIEW_REQUIRED" | "REVISION_REQUIRED",
  reason: string,
  actorId: string,
  req: Request,
) {
  const q = await getQualification(studentId, courseId);
  if (q.derivedStatus === "NOT_CONFIGURED") throw new AppError("NOT_CONFIGURED", "لم تُضبط متطلبات التأهيل لهذا الكورس بعد.", 400);
  if (status === "QUALIFIED" && q.derivedStatus !== "REQUIREMENTS_MET") {
    throw new AppError("REQUIREMENTS_NOT_MET", "لا يمكن اعتماد التأهيل قبل استيفاء جميع المتطلبات الإلزامية.", 400, { missing: q.missingRequired, failed: q.failedRequired });
  }
  const d = await prisma.qualificationDecision.create({
    data: { studentId, courseId, status, reason, reviewerId: actorId, evidence: { derived: q.derivedStatus, tasks: q.tasks.map((t) => ({ id: t.assignmentId, best: t.bestScore, passed: t.passed })) } },
  });
  await writeAuditLog({ actorId, action: "QUALIFICATION_DECISION", entityType: "QualificationDecision", entityId: d.id, severity: AuditLogSeverity.WARNING, metadata: { studentId, courseId, status, reason }, req });
  await recordServerLearningEvent({ studentId, courseId, type: "QUALIFICATION_DECISION", actorId, source: LearningEventSource.ADMIN, metadata: { status } });
  return getQualification(studentId, courseId);
}
