import fs from "node:fs";
import path from "node:path";

import {
  AssessmentDeliveryMode,
  AssessmentSubmissionReviewStatus,
  AssessmentScope,
  CourseStatus,
  LessonStatus,
  type AssessmentSubmission,
} from "@prisma/client";
import type {
  AssessmentSubmissionUiStatus,
  AssessmentSubmissionUpsertBody,
} from "@studyhouse/shared";

import { AppError } from "../lib/AppError.js";
import {
  resolveLocalAssessmentSubmissionPath,
  storeAssessmentSubmissionFile,
  type StoredFileObject,
} from "../lib/fileObjectStorage.js";
import { prisma } from "../lib/prisma.js";
import {
  evaluateCourseFinalLock,
  withAssessmentSchemaReady,
} from "./studentAssessment.service.js";
import { assertStudentEnrollmentForPublishedCourse } from "./studentLearning.service.js";

function mapReviewToUi(
  status: AssessmentSubmissionReviewStatus | null | undefined,
): AssessmentSubmissionUiStatus {
  if (!status) return "not_submitted";
  switch (status) {
    case AssessmentSubmissionReviewStatus.SUBMITTED:
      return "submitted";
    case AssessmentSubmissionReviewStatus.UNDER_REVIEW:
      return "under_review";
    case AssessmentSubmissionReviewStatus.REVIEWED:
      return "reviewed";
    case AssessmentSubmissionReviewStatus.PASSED:
      return "passed";
    case AssessmentSubmissionReviewStatus.FAILED:
      return "failed";
    default:
      return "submitted";
  }
}

export function assessmentSubmissionUiStatusFromReview(
  status: AssessmentSubmissionReviewStatus | null | undefined,
): AssessmentSubmissionUiStatus {
  return mapReviewToUi(status);
}

function fileMeta(
  submission: AssessmentSubmission,
  kind: "submission" | "ai",
) {
  if (kind === "submission") {
    if (!submission.submissionFileUrl && !submission.submissionFileKey) {
      return null;
    }
    return {
      fileName: submission.submissionFileName,
      mimeType: submission.submissionFileMimeType,
      fileSize: submission.submissionFileSize,
      provider: submission.submissionFileProvider,
      downloadPath: `/student/assessment-submissions/${submission.id}/files/submission`,
    };
  }
  if (!submission.aiEvaluationFileUrl && !submission.aiEvaluationFileKey) {
    return null;
  }
  return {
    fileName: submission.aiEvaluationFileName,
    mimeType: submission.aiEvaluationFileMimeType,
    fileSize: submission.aiEvaluationFileSize,
    provider: submission.aiEvaluationFileProvider,
    downloadPath: `/student/assessment-submissions/${submission.id}/files/ai`,
  };
}

function mapSubmissionPublic(submission: AssessmentSubmission) {
  return {
    id: submission.id,
    assessmentId: submission.assessmentId,
    courseId: submission.courseId,
    lessonId: submission.lessonId,
    submittedAt: submission.submittedAt.toISOString(),
    reviewStatus: submission.reviewStatus,
    uiStatus: mapReviewToUi(submission.reviewStatus),
    submissionText: submission.submissionText,
    aiEvaluationText: submission.aiEvaluationText,
    submissionFile: fileMeta(submission, "submission"),
    aiEvaluationFile: fileMeta(submission, "ai"),
    reviewerNotes: submission.reviewerNotes,
    reviewedAt: submission.reviewedAt?.toISOString() ?? null,
    canResubmit: true,
  };
}

export async function loadAssessmentForSubmission(
  studentId: string,
  assessmentId: string,
  options?: { requireAvailable?: boolean },
) {
  const requireAvailable = options?.requireAvailable !== false;
  const assessment = await prisma.assessment.findUnique({
    where: { id: assessmentId },
    select: {
      id: true,
      courseId: true,
      lessonId: true,
      scope: true,
      deliveryMode: true,
      title: true,
      isEnabled: true,
      selfEvaluationEnabled: true,
      assignmentInstructions: true,
      assignmentPdfPath: true,
      assignmentPdfOriginalName: true,
      assignmentPdfProvider: true,
      assignmentPdfKey: true,
      assignmentPdfUrl: true,
      assignmentPdfMimeType: true,
      geminiEvaluationEnabled: true,
      geminiMaxEvaluationsPerStudent: true,
      course: { select: { id: true, status: true } },
    },
  });
  if (!assessment || assessment.course.status !== CourseStatus.PUBLISHED) {
    throw new AppError("NOT_FOUND", "التقييم غير موجود.", 404);
  }

  const { enrollment } = await assertStudentEnrollmentForPublishedCourse(
    studentId,
    assessment.courseId,
  );

  if (requireAvailable) {
    if (!assessment.isEnabled) {
      throw new AppError(
        "ASSESSMENT_DISABLED",
        "التقييم غير مفعّل حالياً.",
        403,
      );
    }

    if (assessment.scope === AssessmentScope.LESSON_QUIZ) {
      if (!assessment.lessonId) {
        throw new AppError(
          "ASSESSMENT_INVALID",
          "إعداد اختبار الدرس غير صالح.",
          400,
        );
      }
      const lesson = await prisma.lesson.findFirst({
        where: {
          id: assessment.lessonId,
          courseId: assessment.courseId,
          status: LessonStatus.PUBLISHED,
        },
        select: { id: true },
      });
      if (!lesson) {
        throw new AppError(
          "NOT_FOUND",
          "الدرس المرتبط بالتقييم غير متاح.",
          404,
        );
      }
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
  }

  return { assessment, enrollment };
}

function applyStoredFile(
  stored: StoredFileObject,
  prefix: "submission" | "ai",
) {
  if (prefix === "submission") {
    return {
      submissionFileUrl: stored.fileUrl,
      submissionFileKey: stored.fileKey,
      submissionFileProvider: stored.provider,
      submissionFileName: stored.originalFileName,
      submissionFileMimeType: stored.mimeType,
      submissionFileSize: stored.fileSize,
    };
  }
  return {
    aiEvaluationFileUrl: stored.fileUrl,
    aiEvaluationFileKey: stored.fileKey,
    aiEvaluationFileProvider: stored.provider,
    aiEvaluationFileName: stored.originalFileName,
    aiEvaluationFileMimeType: stored.mimeType,
    aiEvaluationFileSize: stored.fileSize,
  };
}

export async function upsertStudentAssessmentSubmission(
  studentId: string,
  assessmentId: string,
  body: AssessmentSubmissionUpsertBody,
) {
  return withAssessmentSchemaReady(async () => {
    const { assessment, enrollment } = await loadAssessmentForSubmission(
      studentId,
      assessmentId,
      { requireAvailable: true },
    );

    void AssessmentDeliveryMode;

    const existing = await prisma.assessmentSubmission.findUnique({
      where: {
        assessmentId_studentId: {
          assessmentId: assessment.id,
          studentId,
        },
      },
    });

    let submissionFilePatch: Partial<AssessmentSubmission> = {};
    let aiFilePatch: Partial<AssessmentSubmission> = {};

    if (body.submissionFileBase64) {
      const stored = await storeAssessmentSubmissionFile({
        dataUrl: body.submissionFileBase64,
        originalFileName: body.submissionFileName ?? undefined,
      });
      submissionFilePatch = applyStoredFile(stored, "submission");
    }

    if (body.aiEvaluationFileBase64) {
      const stored = await storeAssessmentSubmissionFile({
        dataUrl: body.aiEvaluationFileBase64,
        originalFileName: body.aiEvaluationFileName ?? undefined,
      });
      aiFilePatch = applyStoredFile(stored, "ai");
    }

    const nextSubmissionText =
      body.submissionText !== undefined
        ? body.submissionText
        : (existing?.submissionText ?? null);
    const nextAiText =
      body.aiEvaluationText !== undefined
        ? body.aiEvaluationText
        : (existing?.aiEvaluationText ?? null);

    const nextSubmissionFileUrl = body.submissionFileBase64
      ? submissionFilePatch.submissionFileUrl
      : existing?.submissionFileUrl;
    const nextAiFileUrl = body.aiEvaluationFileBase64
      ? aiFilePatch.aiEvaluationFileUrl
      : existing?.aiEvaluationFileUrl;

    if (!nextSubmissionText && !nextSubmissionFileUrl) {
      throw new AppError(
        "VALIDATION_ERROR",
        "أضف حل الاختبار كنص أو ملف.",
        400,
      );
    }
    if (!nextAiText && !nextAiFileUrl) {
      throw new AppError(
        "VALIDATION_ERROR",
        "أضف نتيجة تقييم الذكاء الاصطناعي كنص أو ملف.",
        400,
      );
    }

    const data = {
      courseId: assessment.courseId,
      lessonId: assessment.lessonId,
      enrollmentId: enrollment.id,
      submissionText: nextSubmissionText,
      aiEvaluationText: nextAiText,
      ...(body.submissionFileBase64
        ? submissionFilePatch
        : existing
          ? {
              submissionFileUrl: existing.submissionFileUrl,
              submissionFileKey: existing.submissionFileKey,
              submissionFileProvider: existing.submissionFileProvider,
              submissionFileName: existing.submissionFileName,
              submissionFileMimeType: existing.submissionFileMimeType,
              submissionFileSize: existing.submissionFileSize,
            }
          : {}),
      ...(body.aiEvaluationFileBase64
        ? aiFilePatch
        : existing
          ? {
              aiEvaluationFileUrl: existing.aiEvaluationFileUrl,
              aiEvaluationFileKey: existing.aiEvaluationFileKey,
              aiEvaluationFileProvider: existing.aiEvaluationFileProvider,
              aiEvaluationFileName: existing.aiEvaluationFileName,
              aiEvaluationFileMimeType: existing.aiEvaluationFileMimeType,
              aiEvaluationFileSize: existing.aiEvaluationFileSize,
            }
          : {}),
      submittedAt: new Date(),
      reviewStatus: AssessmentSubmissionReviewStatus.SUBMITTED,
      reviewedById: null,
      reviewedAt: null,
      reviewerNotes: null,
    };

    const saved = existing
      ? await prisma.assessmentSubmission.update({
          where: { id: existing.id },
          data,
        })
      : await prisma.assessmentSubmission.create({
          data: {
            assessmentId: assessment.id,
            studentId,
            ...data,
          },
        });

    return {
      created: !existing,
      resubmitted: Boolean(existing),
      submission: mapSubmissionPublic(saved),
      message: existing
        ? "تم تحديث تسليم الاختبار بنجاح."
        : "تم تسليم الاختبار بنجاح.",
    };
  });
}

export async function getStudentAssessmentSubmission(
  studentId: string,
  assessmentId: string,
) {
  return withAssessmentSchemaReady(async () => {
    await loadAssessmentForSubmission(studentId, assessmentId, {
      requireAvailable: false,
    });
    const submission = await prisma.assessmentSubmission.findUnique({
      where: {
        assessmentId_studentId: { assessmentId, studentId },
      },
    });
    if (!submission) {
      return {
        uiStatus: "not_submitted" as const,
        submission: null,
      };
    }
    return {
      uiStatus: mapReviewToUi(submission.reviewStatus),
      submission: mapSubmissionPublic(submission),
    };
  });
}

export async function getStudentSubmissionFileDownload(
  studentId: string,
  submissionId: string,
  kind: "submission" | "ai",
) {
  return withAssessmentSchemaReady(async () => {
    const submission = await prisma.assessmentSubmission.findUnique({
      where: { id: submissionId },
    });
    if (!submission || submission.studentId !== studentId) {
      throw new AppError("NOT_FOUND", "التسليم غير موجود.", 404);
    }

    const provider =
      kind === "submission"
        ? submission.submissionFileProvider
        : submission.aiEvaluationFileProvider;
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

    if (!fileUrl && !fileKey) {
      throw new AppError("NOT_FOUND", "لا يوجد ملف لهذا التسليم.", 404);
    }

    if (provider === "cloudinary" && fileUrl?.startsWith("http")) {
      return {
        mode: "redirect" as const,
        url: fileUrl,
        fileKey,
        fileName: fileName ?? "file",
        mimeType: mimeType ?? "application/octet-stream",
      };
    }

    if (fileUrl?.startsWith("http")) {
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

export async function loadSubmissionStatusesForAssessments(
  studentId: string,
  assessmentIds: string[],
): Promise<
  Map<
    string,
    {
      submissionId: string;
      uiStatus: AssessmentSubmissionUiStatus;
    }
  >
> {
  if (assessmentIds.length === 0) return new Map();
  try {
    const rows = await prisma.assessmentSubmission.findMany({
      where: {
        studentId,
        assessmentId: { in: assessmentIds },
      },
      select: {
        id: true,
        assessmentId: true,
        reviewStatus: true,
      },
    });
    return new Map(
      rows.map((r) => [
        r.assessmentId,
        {
          submissionId: r.id,
          uiStatus: mapReviewToUi(r.reviewStatus),
        },
      ]),
    );
  } catch {
    return new Map();
  }
}
