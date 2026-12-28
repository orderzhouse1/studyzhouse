import { recordServerLearningEvent } from "./learningTelemetry.service.js";
import {
  AssessmentScope,
  EnrollmentStatus,
  LessonStatus,
  UserRole,
} from "@prisma/client";
import type { Request } from "express";

import { AppError } from "../lib/AppError.js";
import { prisma } from "../lib/prisma.js";
import { writeAuditLog } from "./audit.service.js";
import { updateEnrollmentProgressPercent } from "./studentLearning.service.js";
import { evaluateCourseFinalLock } from "./studentAssessment.service.js";
import { syncAutomaticQualificationSafe } from "./qualification.service.js";

export type FinalAssessmentEligibilityCode =
  | "available_normally"
  | "available_by_override"
  | "locked_prerequisites"
  | "submitted"
  | "no_final_assessment"
  | "unpublished_or_disabled"
  | "enrollment_inactive";

function assertSuperAdmin(role: string | undefined): void {
  if (role !== UserRole.SUPER_ADMIN) {
    throw new AppError(
      "FORBIDDEN",
      "إدارة تقدّم الدورات متاحة لمدير النظام الأعلى فقط.",
      403,
    );
  }
}

async function loadActiveEnrollmentOrThrow(
  studentId: string,
  enrollmentId: string,
) {
  const enrollment = await prisma.enrollment.findFirst({
    where: { id: enrollmentId, studentId },
    include: {
      course: { select: { id: true, title: true, slug: true, status: true } },
      student: { select: { id: true, fullName: true, email: true, role: true } },
    },
  });
  if (!enrollment) {
    throw new AppError("NOT_FOUND", "التسجيل غير موجود لهذا الطالب.", 404);
  }
  if (enrollment.student.role !== UserRole.STUDENT) {
    throw new AppError("BAD_REQUEST", "المستخدم المحدد ليس طالباً.", 400);
  }
  return enrollment;
}

async function loadCourseFinalAssessment(courseId: string) {
  return prisma.assessment.findFirst({
    where: {
      courseId,
      scope: AssessmentScope.COURSE_FINAL,
    },
    select: {
      id: true,
      title: true,
      isEnabled: true,
      deliveryMode: true,
      selfEvaluationEnabled: true,
      geminiEvaluationEnabled: true,
    },
    orderBy: { createdAt: "asc" },
  });
}

export async function getEnrollmentProgressControl(
  actor: { userId: string; role: string },
  studentId: string,
  enrollmentId: string,
) {
  assertSuperAdmin(actor.role);
  const enrollment = await loadActiveEnrollmentOrThrow(studentId, enrollmentId);

  const [publishedLessons, progressRows, finalAssessment] = await Promise.all([
    prisma.lesson.findMany({
      where: { courseId: enrollment.courseId, status: LessonStatus.PUBLISHED },
      select: {
        id: true,
        title: true,
        sortOrder: true,
        isRequired: true,
        sectionId: true,
        section: { select: { title: true, sortOrder: true } },
      },
      orderBy: [{ section: { sortOrder: "asc" } }, { sortOrder: "asc" }],
    }),
    prisma.lessonProgress.findMany({
      where: { enrollmentId: enrollment.id },
      select: {
        lessonId: true,
        isCompleted: true,
        completedAt: true,
        watchedSeconds: true,
        adminCompleted: true,
        adminCompletedById: true,
      },
    }),
    loadCourseFinalAssessment(enrollment.courseId),
  ]);

  const progressByLesson = new Map(progressRows.map((p) => [p.lessonId, p]));
  const completedCount = publishedLessons.filter(
    (l) => progressByLesson.get(l.id)?.isCompleted,
  ).length;
  const totalLessons = publishedLessons.length;
  const progressPercent =
    totalLessons === 0
      ? 0
      : Math.min(100, Math.round((completedCount / totalLessons) * 100));

  const lock =
    enrollment.status === EnrollmentStatus.ACTIVE
      ? await evaluateCourseFinalLock(
          studentId,
          enrollment.id,
          enrollment.courseId,
        )
      : { locked: true, lockReason: "التسجيل غير نشط." };

  let submission: {
    id: string;
    reviewStatus: string;
    submittedAt: string | null;
    uiStatus: string | null;
  } | null = null;
  if (finalAssessment) {
    const sub = await prisma.assessmentSubmission.findUnique({
      where: {
        assessmentId_studentId: {
          assessmentId: finalAssessment.id,
          studentId,
        },
      },
      select: {
        id: true,
        reviewStatus: true,
        submittedAt: true,
      },
    });
    if (sub) {
      submission = {
        id: sub.id,
        reviewStatus: sub.reviewStatus,
        submittedAt: sub.submittedAt?.toISOString() ?? null,
        uiStatus: null,
      };
    }
  }

  const overrideActive = Boolean(enrollment.finalAssessmentAccessOverrideAt);
  let eligibility: FinalAssessmentEligibilityCode;
  let eligibilityReason: string;

  if (enrollment.status !== EnrollmentStatus.ACTIVE) {
    eligibility = "enrollment_inactive";
    eligibilityReason = "التسجيل غير نشط؛ لا يمكن فتح الاختبار النهائي.";
  } else if (!finalAssessment) {
    eligibility = "no_final_assessment";
    eligibilityReason = "لا يوجد اختبار نهائي مرتبط بهذا الكورس.";
  } else if (!finalAssessment.isEnabled) {
    eligibility = "unpublished_or_disabled";
    eligibilityReason = "الاختبار النهائي موجود لكنه غير مفعّل حالياً.";
  } else if (submission) {
    eligibility = "submitted";
    eligibilityReason = "يوجد تسليم سابق للاختبار النهائي.";
  } else if (overrideActive && !lock.locked) {
    eligibility = "available_by_override";
    eligibilityReason =
      "متاح باستثناء إداري من مدير النظام الأعلى (بدون تغيير نسبة تقدّم الدروس).";
  } else if (lock.locked) {
    eligibility = "locked_prerequisites";
    eligibilityReason = lock.lockReason ?? "مقفول بسبب متطلبات غير مكتملة.";
  } else {
    eligibility = "available_normally";
    eligibilityReason = "متاح وفق شروط التقدّم العادية.";
  }

  const unmet: string[] = [];
  if (lock.locked && lock.lockReason) unmet.push(lock.lockReason);

  return {
    student: {
      id: enrollment.student.id,
      fullName: enrollment.student.fullName,
      email: enrollment.student.email,
    },
    enrollment: {
      id: enrollment.id,
      status: enrollment.status,
      progressPercent: enrollment.progressPercent,
      source: enrollment.source,
      finalAssessmentAccessOverrideAt:
        enrollment.finalAssessmentAccessOverrideAt?.toISOString() ?? null,
      finalAssessmentAccessOverrideReason:
        enrollment.finalAssessmentAccessOverrideReason,
    },
    course: enrollment.course,
    progress: {
      completedLessons: completedCount,
      totalLessons,
      progressPercent,
      remainingLessons: Math.max(0, totalLessons - completedCount),
    },
    finalAssessment: finalAssessment
      ? {
          id: finalAssessment.id,
          title: finalAssessment.title,
          isEnabled: finalAssessment.isEnabled,
          deliveryMode: finalAssessment.deliveryMode,
          geminiEvaluationEnabled: finalAssessment.geminiEvaluationEnabled,
        }
      : null,
    finalEligibility: {
      code: eligibility,
      reason: eligibilityReason,
      locked: eligibility === "locked_prerequisites",
      overrideActive,
      unmetPrerequisites: unmet,
    },
    submission,
    lessons: publishedLessons.map((lesson) => {
      const p = progressByLesson.get(lesson.id);
      return {
        id: lesson.id,
        title: lesson.title,
        isRequired: lesson.isRequired,
        sectionTitle: lesson.section?.title ?? null,
        isCompleted: Boolean(p?.isCompleted),
        adminCompleted: Boolean(p?.adminCompleted),
        completedAt: p?.completedAt?.toISOString() ?? null,
        watchedSeconds: p?.watchedSeconds ?? 0,
      };
    }),
  };
}

export async function completeRemainingLessonsForEnrollment(
  actor: { userId: string; role: string },
  studentId: string,
  enrollmentId: string,
  reason: string,
  req?: Request,
) {
  assertSuperAdmin(actor.role);
  const enrollment = await loadActiveEnrollmentOrThrow(studentId, enrollmentId);
  if (enrollment.status !== EnrollmentStatus.ACTIVE) {
    throw new AppError(
      "ENROLLMENT_INACTIVE",
      "لا يمكن إكمال الدروس لتسجيل غير نشط.",
      409,
    );
  }

  const published = await prisma.lesson.findMany({
    where: { courseId: enrollment.courseId, status: LessonStatus.PUBLISHED },
    select: { id: true },
  });
  const existing = await prisma.lessonProgress.findMany({
    where: { enrollmentId: enrollment.id },
    select: { lessonId: true, isCompleted: true },
  });
  const existingIds = new Set(existing.map((e) => e.lessonId));
  const completedSet = new Set(
    existing.filter((e) => e.isCompleted).map((e) => e.lessonId),
  );
  const toComplete = published.filter((l) => !completedSet.has(l.id));
  const toCreate = toComplete.filter((l) => !existingIds.has(l.id));
  const toUpdateIds = toComplete
    .filter((l) => existingIds.has(l.id))
    .map((l) => l.id);
  const beforePct = enrollment.progressPercent;
  const now = new Date();

  // Batch writes (avoid interactive-tx timeouts on large courses / Neon).
  // Never touch already-completed genuine rows (filtered out of toComplete).
  await prisma.$transaction(
    async (tx) => {
      if (toCreate.length > 0) {
        await tx.lessonProgress.createMany({
          data: toCreate.map((lesson) => ({
            enrollmentId: enrollment.id,
            studentId,
            courseId: enrollment.courseId,
            lessonId: lesson.id,
            isCompleted: true,
            completedAt: now,
            adminCompleted: true,
            adminCompletedById: actor.userId,
            // Do not invent watch-time
            watchedSeconds: 0,
          })),
          skipDuplicates: true,
        });
      }
      if (toUpdateIds.length > 0) {
        await tx.lessonProgress.updateMany({
          where: {
            enrollmentId: enrollment.id,
            lessonId: { in: toUpdateIds },
            isCompleted: false,
          },
          data: {
            isCompleted: true,
            completedAt: now,
            adminCompleted: true,
            adminCompletedById: actor.userId,
          },
        });
      }
    },
    { timeout: 60_000, maxWait: 20_000 },
  );

  const progressPercent = await updateEnrollmentProgressPercent(
    enrollment.id,
    enrollment.courseId,
  );

  await recordServerLearningEvent({ studentId, type: "ADMIN_LESSONS_BULK_COMPLETED", courseId: enrollment.courseId, actorId: actor.userId, source: "ADMIN", metadata: { reason, count: toComplete.length } });
  await writeAuditLog({
    actorId: actor.userId,
    action: "STUDENT_COURSE_LESSONS_BULK_COMPLETED",
    entityType: "Enrollment",
    entityId: enrollment.id,
    severity: "WARNING",
    metadata: {
      reason,
      studentId,
      courseId: enrollment.courseId,
      completedNow: toComplete.length,
      totalPublished: published.length,
    },
    beforeJson: {
      progressPercent: beforePct,
      completedLessons: completedSet.size,
    },
    afterJson: {
      progressPercent,
      completedLessons: completedSet.size + toComplete.length,
    },
    req,
  });

  await syncAutomaticQualificationSafe(enrollment.courseId, [studentId]);
  return getEnrollmentProgressControl(actor, studentId, enrollmentId);
}

export async function markLessonCompleteAdmin(
  actor: { userId: string; role: string },
  studentId: string,
  enrollmentId: string,
  lessonId: string,
  reason: string,
  req?: Request,
) {
  assertSuperAdmin(actor.role);
  const enrollment = await loadActiveEnrollmentOrThrow(studentId, enrollmentId);
  if (enrollment.status !== EnrollmentStatus.ACTIVE) {
    throw new AppError("ENROLLMENT_INACTIVE", "التسجيل غير نشط.", 409);
  }
  const lesson = await prisma.lesson.findFirst({
    where: {
      id: lessonId,
      courseId: enrollment.courseId,
      status: LessonStatus.PUBLISHED,
    },
    select: { id: true, title: true },
  });
  if (!lesson) {
    throw new AppError("NOT_FOUND", "الدرس غير موجود أو غير منشور.", 404);
  }

  const before = await prisma.lessonProgress.findUnique({
    where: {
      enrollmentId_lessonId: { enrollmentId: enrollment.id, lessonId },
    },
  });
  const now = new Date();

  // Preserve genuine student completions: never re-tag them as adminCompleted.
  if (before?.isCompleted && !before.adminCompleted) {
    // Idempotent no-op for student-owned completion.
  } else {
    await prisma.lessonProgress.upsert({
      where: {
        enrollmentId_lessonId: { enrollmentId: enrollment.id, lessonId },
      },
      create: {
        enrollmentId: enrollment.id,
        studentId,
        courseId: enrollment.courseId,
        lessonId,
        isCompleted: true,
        completedAt: now,
        adminCompleted: true,
        adminCompletedById: actor.userId,
        watchedSeconds: 0,
      },
      update: {
        isCompleted: true,
        completedAt: before?.completedAt ?? now,
        adminCompleted: true,
        adminCompletedById: actor.userId,
      },
    });
  }

  const progressPercent = await updateEnrollmentProgressPercent(
    enrollment.id,
    enrollment.courseId,
  );

  await recordServerLearningEvent({ studentId, type: "ADMIN_LESSON_COMPLETED", courseId: enrollment.courseId, lessonId, actorId: actor.userId, source: "ADMIN", metadata: { reason } });
  await writeAuditLog({
    actorId: actor.userId,
    action: "STUDENT_LESSON_MARKED_COMPLETE",
    entityType: "LessonProgress",
    entityId: lessonId,
    severity: "WARNING",
    metadata: { reason, studentId, courseId: enrollment.courseId, enrollmentId },
    beforeJson: before
      ? {
          isCompleted: before.isCompleted,
          adminCompleted: before.adminCompleted,
        }
      : null,
    afterJson: { isCompleted: true, progressPercent },
    req,
  });

  await syncAutomaticQualificationSafe(enrollment.courseId, [studentId]);
  return getEnrollmentProgressControl(actor, studentId, enrollmentId);
}

export async function revertAdminLessonCompletion(
  actor: { userId: string; role: string },
  studentId: string,
  enrollmentId: string,
  lessonId: string,
  reason: string,
  req?: Request,
) {
  assertSuperAdmin(actor.role);
  const enrollment = await loadActiveEnrollmentOrThrow(studentId, enrollmentId);
  const row = await prisma.lessonProgress.findUnique({
    where: {
      enrollmentId_lessonId: { enrollmentId: enrollment.id, lessonId },
    },
  });
  if (!row || !row.isCompleted) {
    throw new AppError("NOT_FOUND", "لا يوجد إكمال لهذا الدرس.", 404);
  }
  if (!row.adminCompleted) {
    throw new AppError(
      "CANNOT_REVERT_STUDENT_PROGRESS",
      "لا يمكن التراجع عن إكمال أنجزه الطالب بنفسه.",
      409,
    );
  }

  await prisma.lessonProgress.update({
    where: { id: row.id },
    data: {
      isCompleted: false,
      completedAt: null,
      adminCompleted: false,
      adminCompletedById: null,
      // preserve watchedSeconds if any
    },
  });

  const progressPercent = await updateEnrollmentProgressPercent(
    enrollment.id,
    enrollment.courseId,
  );

  await recordServerLearningEvent({ studentId, type: "ADMIN_LESSON_COMPLETION_REVERTED", courseId: enrollment.courseId, lessonId, actorId: actor.userId, source: "ADMIN", metadata: { reason } });
  await writeAuditLog({
    actorId: actor.userId,
    action: "STUDENT_ADMIN_LESSON_COMPLETION_REVERTED",
    entityType: "LessonProgress",
    entityId: lessonId,
    severity: "WARNING",
    metadata: { reason, studentId, courseId: enrollment.courseId, enrollmentId },
    beforeJson: {
      isCompleted: true,
      adminCompleted: true,
    },
    afterJson: { isCompleted: false, progressPercent },
    req,
  });

  await syncAutomaticQualificationSafe(enrollment.courseId, [studentId]);
  return getEnrollmentProgressControl(actor, studentId, enrollmentId);
}

export async function grantFinalAssessmentAccessOverride(
  actor: { userId: string; role: string },
  studentId: string,
  enrollmentId: string,
  reason: string,
  req?: Request,
) {
  assertSuperAdmin(actor.role);
  const enrollment = await loadActiveEnrollmentOrThrow(studentId, enrollmentId);
  if (enrollment.status !== EnrollmentStatus.ACTIVE) {
    throw new AppError(
      "ENROLLMENT_INACTIVE",
      "لا يمكن منح الاستثناء لتسجيل غير نشط.",
      409,
    );
  }
  const finalAssessment = await loadCourseFinalAssessment(enrollment.courseId);
  if (!finalAssessment || !finalAssessment.isEnabled) {
    throw new AppError(
      "FINAL_ASSESSMENT_UNAVAILABLE",
      "لا يوجد اختبار نهائي مفعّل لمنحه الاستثناء.",
      409,
    );
  }

  const before = {
    overrideAt: enrollment.finalAssessmentAccessOverrideAt,
    reason: enrollment.finalAssessmentAccessOverrideReason,
    progressPercent: enrollment.progressPercent,
  };

  const updated = await prisma.enrollment.update({
    where: { id: enrollment.id },
    data: {
      finalAssessmentAccessOverrideAt: new Date(),
      finalAssessmentAccessOverrideById: actor.userId,
      finalAssessmentAccessOverrideReason: reason,
      // Explicitly do NOT change progressPercent / completionSource / status
    },
  });

  await writeAuditLog({
    actorId: actor.userId,
    action: "STUDENT_FINAL_ASSESSMENT_ACCESS_GRANTED",
    entityType: "Enrollment",
    entityId: enrollment.id,
    severity: "WARNING",
    metadata: {
      reason,
      studentId,
      courseId: enrollment.courseId,
      assessmentId: finalAssessment.id,
    },
    beforeJson: before as unknown as Record<string, unknown>,
    afterJson: {
      overrideAt: updated.finalAssessmentAccessOverrideAt,
      reason: updated.finalAssessmentAccessOverrideReason,
      progressPercent: updated.progressPercent,
    },
    req,
  });

  await syncAutomaticQualificationSafe(enrollment.courseId, [studentId]);
  return getEnrollmentProgressControl(actor, studentId, enrollmentId);
}

export async function revokeFinalAssessmentAccessOverride(
  actor: { userId: string; role: string },
  studentId: string,
  enrollmentId: string,
  reason: string,
  req?: Request,
) {
  assertSuperAdmin(actor.role);
  const enrollment = await loadActiveEnrollmentOrThrow(studentId, enrollmentId);
  if (!enrollment.finalAssessmentAccessOverrideAt) {
    throw new AppError(
      "NO_OVERRIDE",
      "لا توجد إتاحة استثنائية لإلغائها.",
      409,
    );
  }

  const before = {
    overrideAt: enrollment.finalAssessmentAccessOverrideAt,
    reason: enrollment.finalAssessmentAccessOverrideReason,
  };

  await prisma.enrollment.update({
    where: { id: enrollment.id },
    data: {
      finalAssessmentAccessOverrideAt: null,
      finalAssessmentAccessOverrideById: null,
      finalAssessmentAccessOverrideReason: null,
    },
  });

  await writeAuditLog({
    actorId: actor.userId,
    action: "STUDENT_FINAL_ASSESSMENT_ACCESS_REVOKED",
    entityType: "Enrollment",
    entityId: enrollment.id,
    severity: "WARNING",
    metadata: { reason, studentId, courseId: enrollment.courseId },
    beforeJson: before as unknown as Record<string, unknown>,
    afterJson: { overrideAt: null },
    req,
  });

  await syncAutomaticQualificationSafe(enrollment.courseId, [studentId]);
  return getEnrollmentProgressControl(actor, studentId, enrollmentId);
}
