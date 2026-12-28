import {
  AssessmentScope,
  AssessmentSubmissionReviewStatus,
  Prisma,
  UserRole,
} from "@prisma/client";
import type {
  SuperAdminAssessmentSubmissionReviewBody,
  SuperAdminAssessmentSubmissionsStudentsQuery,
} from "@studyhouse/shared";

import { AppError } from "../lib/AppError.js";
import {
  resolveLocalAssessmentSubmissionPath,
  type FileObjectProvider,
} from "../lib/fileObjectStorage.js";
import { prisma } from "../lib/prisma.js";
import { assessmentSubmissionUiStatusFromReview } from "./assessmentSubmission.service.js";
import { withAssessmentSchemaReady } from "./studentAssessment.service.js";
import { syncAutomaticQualificationSafe } from "./qualification.service.js";
import fs from "node:fs";
import path from "node:path";

const PENDING_STATUSES: AssessmentSubmissionReviewStatus[] = [
  AssessmentSubmissionReviewStatus.SUBMITTED,
  AssessmentSubmissionReviewStatus.UNDER_REVIEW,
];

const REVIEWED_STATUSES: AssessmentSubmissionReviewStatus[] = [
  AssessmentSubmissionReviewStatus.REVIEWED,
  AssessmentSubmissionReviewStatus.PASSED,
  AssessmentSubmissionReviewStatus.FAILED,
];

function mapAdminFile(
  submissionId: string,
  kind: "submission" | "ai",
  meta: {
    url: string | null;
    key: string | null;
    provider: string | null;
    name: string | null;
    mime: string | null;
    size: number | null;
  },
) {
  if (!meta.url && !meta.key) return null;
  return {
    fileName: meta.name,
    mimeType: meta.mime,
    fileSize: meta.size,
    provider: meta.provider as FileObjectProvider | null,
    downloadPath: `/super-admin/assessment-submissions/${submissionId}/files/${kind}`,
  };
}

export async function listStudentsWithAssessmentSubmissions(
  query: SuperAdminAssessmentSubmissionsStudentsQuery,
) {
  return withAssessmentSchemaReady(async () => {
    const page = query.page;
    const pageSize = query.pageSize;
    const search = query.search?.trim();

    const statusFilter = query.reviewStatus
      ? { reviewStatus: query.reviewStatus }
      : {};

    const studentWhere: Prisma.UserWhereInput = {
      role: UserRole.STUDENT,
      assessmentSubmissions: {
        some: statusFilter,
      },
      ...(search
        ? {
            OR: [
              { fullName: { contains: search, mode: "insensitive" } },
              { email: { contains: search, mode: "insensitive" } },
            ],
          }
        : {}),
    };

    const total = await prisma.user.count({ where: studentWhere });

    const students = await prisma.user.findMany({
      where: studentWhere,
      orderBy: { fullName: "asc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
      select: {
        id: true,
        fullName: true,
        email: true,
        assessmentSubmissions: {
          where: statusFilter,
          select: {
            id: true,
            courseId: true,
            reviewStatus: true,
            submittedAt: true,
          },
          orderBy: { submittedAt: "desc" },
        },
      },
    });

    const items = students.map((s) => {
      const subs = s.assessmentSubmissions;
      const courseIds = new Set(subs.map((x) => x.courseId));
      const pendingCount = subs.filter((x) =>
        PENDING_STATUSES.includes(x.reviewStatus),
      ).length;
      const reviewedCount = subs.filter((x) =>
        REVIEWED_STATUSES.includes(x.reviewStatus),
      ).length;
      return {
        userId: s.id,
        fullName: s.fullName,
        email: s.email,
        submissionCount: subs.length,
        courseCount: courseIds.size,
        lastSubmittedAt: subs[0]?.submittedAt.toISOString() ?? null,
        pendingReviewCount: pendingCount,
        reviewedCount,
      };
    });

    return {
      items,
      meta: {
        page,
        pageSize,
        total,
        totalPages: Math.max(1, Math.ceil(total / pageSize)),
      },
    };
  });
}

export async function getStudentAssessmentSubmissionsGrouped(
  userId: string,
) {
  return withAssessmentSchemaReady(async () => {
    const student = await prisma.user.findFirst({
      where: { id: userId, role: UserRole.STUDENT },
      select: { id: true, fullName: true, email: true },
    });
    if (!student) {
      throw new AppError("NOT_FOUND", "الطالب غير موجود.", 404);
    }

    const submissions = await prisma.assessmentSubmission.findMany({
      where: { studentId: userId },
      include: {
        assessment: {
          select: {
            id: true,
            title: true,
            scope: true,
            deliveryMode: true,
            lessonId: true,
          },
        },
        course: {
          select: { id: true, title: true, slug: true },
        },
        lesson: {
          select: { id: true, title: true, sortOrder: true },
        },
        attempt: {
          select: { id: true, score: true, passed: true, status: true },
        },
      },
      orderBy: { submittedAt: "desc" },
    });

    if (submissions.length === 0) {
      throw new AppError(
        "NOT_FOUND",
        "لا توجد تسليمات لهذا الطالب.",
        404,
      );
    }

    type CourseBucket = {
      courseId: string;
      courseTitle: string;
      courseSlug: string | null;
      courseFinal: ReturnType<typeof mapGroupedItem> | null;
      lessonQuizzes: ReturnType<typeof mapGroupedItem>[];
    };

    function mapGroupedItem(
      s: (typeof submissions)[number],
    ) {
      return {
        submissionId: s.id,
        assessmentId: s.assessmentId,
        assessmentTitle: s.assessment.title,
        scope: s.assessment.scope,
        deliveryMode: s.assessment.deliveryMode,
        lessonId: s.lessonId,
        lessonTitle: s.lesson?.title ?? null,
        lessonSortOrder: s.lesson?.sortOrder ?? null,
        submittedAt: s.submittedAt.toISOString(),
        reviewStatus: s.reviewStatus,
        uiStatus: assessmentSubmissionUiStatusFromReview(s.reviewStatus),
        score: s.attempt?.score ?? null,
        passed: s.attempt?.passed ?? null,
        submissionText: s.submissionText,
        aiEvaluationText: s.aiEvaluationText,
        submissionFile: mapAdminFile(s.id, "submission", {
          url: s.submissionFileUrl,
          key: s.submissionFileKey,
          provider: s.submissionFileProvider,
          name: s.submissionFileName,
          mime: s.submissionFileMimeType,
          size: s.submissionFileSize,
        }),
        aiEvaluationFile: mapAdminFile(s.id, "ai", {
          url: s.aiEvaluationFileUrl,
          key: s.aiEvaluationFileKey,
          provider: s.aiEvaluationFileProvider,
          name: s.aiEvaluationFileName,
          mime: s.aiEvaluationFileMimeType,
          size: s.aiEvaluationFileSize,
        }),
        reviewerNotes: s.reviewerNotes,
        reviewedAt: s.reviewedAt?.toISOString() ?? null,
      };
    }

    const byCourse = new Map<string, CourseBucket>();
    for (const s of submissions) {
      let bucket = byCourse.get(s.courseId);
      if (!bucket) {
        bucket = {
          courseId: s.course.id,
          courseTitle: s.course.title,
          courseSlug: s.course.slug,
          courseFinal: null,
          lessonQuizzes: [],
        };
        byCourse.set(s.courseId, bucket);
      }
      const item = mapGroupedItem(s);
      if (s.assessment.scope === AssessmentScope.COURSE_FINAL) {
        if (
          !bucket.courseFinal ||
          new Date(item.submittedAt) >
            new Date(bucket.courseFinal.submittedAt)
        ) {
          bucket.courseFinal = item;
        }
      } else {
        bucket.lessonQuizzes.push(item);
      }
    }

    for (const bucket of byCourse.values()) {
      bucket.lessonQuizzes.sort((a, b) => {
        const ao = a.lessonSortOrder ?? 9999;
        const bo = b.lessonSortOrder ?? 9999;
        if (ao !== bo) return ao - bo;
        return (
          new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime()
        );
      });
    }

    const courses = [...byCourse.values()].sort((a, b) =>
      a.courseTitle.localeCompare(b.courseTitle, "ar"),
    );

    return {
      student: {
        userId: student.id,
        fullName: student.fullName,
        email: student.email,
      },
      courses,
    };
  });
}

export async function reviewAssessmentSubmission(
  reviewerId: string,
  submissionId: string,
  body: SuperAdminAssessmentSubmissionReviewBody,
) {
  return withAssessmentSchemaReady(async () => {
    const existing = await prisma.assessmentSubmission.findUnique({
      where: { id: submissionId },
      select: { id: true },
    });
    if (!existing) {
      throw new AppError("NOT_FOUND", "التسليم غير موجود.", 404);
    }

    const updated = await prisma.assessmentSubmission.update({
      where: { id: submissionId },
      data: {
        reviewStatus: body.reviewStatus,
        reviewerNotes: body.reviewerNotes,
        reviewedById: reviewerId,
        reviewedAt: new Date(),
      },
    });
    // A staff-reviewed PDF final counts towards qualification in ordinary courses.
    await syncAutomaticQualificationSafe(updated.courseId, [updated.studentId]);

    return {
      submissionId: updated.id,
      reviewStatus: updated.reviewStatus,
      uiStatus: assessmentSubmissionUiStatusFromReview(updated.reviewStatus),
      reviewerNotes: updated.reviewerNotes,
      reviewedAt: updated.reviewedAt?.toISOString() ?? null,
      message: "تم حفظ مراجعة التسليم.",
      // Explicit: does not complete enrollment / issue certificate in this phase.
      enrollmentCompletionChanged: false,
    };
  });
}

export async function getAdminSubmissionFileDownload(
  submissionId: string,
  kind: "submission" | "ai",
) {
  return withAssessmentSchemaReady(async () => {
    const submission = await prisma.assessmentSubmission.findUnique({
      where: { id: submissionId },
    });
    if (!submission) {
      throw new AppError("NOT_FOUND", "التسليم غير موجود.", 404);
    }

    const fileUrl =
      kind === "submission"
        ? submission.submissionFileUrl
        : submission.aiEvaluationFileUrl;
    const fileKey =
      kind === "submission"
        ? submission.submissionFileKey
        : submission.aiEvaluationFileKey;
    const fileName =
      kind === "submission"
        ? submission.submissionFileName
        : submission.aiEvaluationFileName;
    const mimeType =
      kind === "submission"
        ? submission.submissionFileMimeType
        : submission.aiEvaluationFileMimeType;
    const provider =
      kind === "submission"
        ? submission.submissionFileProvider
        : submission.aiEvaluationFileProvider;

    if (!fileUrl && !fileKey) {
      throw new AppError("NOT_FOUND", "لا يوجد ملف لهذا التسليم.", 404);
    }

    if (
      (provider === "cloudinary" || fileUrl?.startsWith("http")) &&
      fileUrl?.startsWith("http")
    ) {
      return {
        mode: "redirect" as const,
        url: fileUrl,
        fileKey,
        fileName: fileName ?? "file",
        mimeType: mimeType ?? "application/octet-stream",
      };
    }

    const key = fileKey ?? path.basename(fileUrl ?? "");
    const absolutePath = resolveLocalAssessmentSubmissionPath(key);
    if (!fs.existsSync(absolutePath)) {
      throw new AppError("NOT_FOUND", "الملف غير متوفر حالياً.", 404);
    }
    return {
      mode: "file" as const,
      absolutePath,
      fileName: fileName ?? path.basename(absolutePath),
      mimeType: mimeType ?? "application/octet-stream",
    };
  });
}
