import {
  AssessmentDeliveryMode,
  CourseStatus,
  EnrollmentStatus,
  UserRole,
} from "@prisma/client";
import type { AdminAssessmentPdfUploadBody } from "@studyhouse/shared";

import {
  loadAssignmentFileState,
  selectAssignmentDownloadMeta,
} from "../lib/assessmentAssignmentFiles.js";
import {
  type AssessmentAssignmentPdfMeta,
  assignmentFileMissingError,
  openAssessmentAssignmentPdf,
  type OpenedAssessmentAssignmentPdf,
} from "../lib/assessmentAssignmentPdfStorage.js";
import { AppError } from "../lib/AppError.js";
import { prisma } from "../lib/prisma.js";
import { withAssessmentSchemaReady } from "./studentAssessment.service.js";

async function loadPdfAssignment(assessmentId: string) {
  const assessment = await prisma.assessment.findUnique({
    where: { id: assessmentId },
    select: {
      id: true,
      courseId: true,
      lessonId: true,
      scope: true,
      deliveryMode: true,
      assignmentPdfPath: true,
      assignmentPdfOriginalName: true,
      assignmentPdfSize: true,
      assignmentPdfProvider: true,
      assignmentPdfKey: true,
      assignmentPdfUrl: true,
      assignmentPdfMimeType: true,
      isEnabled: true,
    },
  });
  if (!assessment) {
    throw new AppError("NOT_FOUND", "التقييم غير موجود.", 404);
  }
  return assessment;
}

function assertPdfAssignmentMode(deliveryMode: AssessmentDeliveryMode): void {
  if (deliveryMode !== AssessmentDeliveryMode.PDF_ASSIGNMENT) {
    throw new AppError(
      "ASSESSMENT_INVALID",
      "هذا التقييم ليس من نوع ملف PDF.",
      400,
    );
  }
}

export type AssignmentPdfDownload = OpenedAssessmentAssignmentPdf & {
  downloadName: string;
};

/** Shared by admin and student download routes after access checks. */
export async function resolveAssignmentPdfDownload(
  meta: AssessmentAssignmentPdfMeta,
): Promise<AssignmentPdfDownload> {
  const opened = await openAssessmentAssignmentPdf(meta);
  return {
    ...opened,
    downloadName: meta.assignmentPdfOriginalName?.trim() || "assignment.pdf",
  };
}

/** Legacy single-file upload. Adds a file; it does not delete the other files. */
export async function uploadAssessmentAssignmentPdfAdmin(
  assessmentId: string,
  body: AdminAssessmentPdfUploadBody,
) {
  const { uploadAssessmentAssignmentFilesAdmin } = await import(
    "./assessmentAssignmentFile.service.js"
  );
  const listed = await uploadAssessmentAssignmentFilesAdmin(assessmentId, {
    files: [{ fileBase64: body.fileBase64, fileName: body.fileName }],
  });
  const newest = listed.files[listed.files.length - 1];
  return {
    assessmentId,
    assignmentPdfOriginalName: newest?.originalFileName ?? null,
    assignmentPdfSize: newest?.size ?? null,
    assignmentPdfUploadedAt: newest?.createdAt ?? null,
    assignmentPdfStatus: listed.hasAssignmentFiles
      ? ("available" as const)
      : newest
        ? ("missing" as const)
        : ("none" as const),
    hasAssignmentPdf: listed.hasAssignmentFiles,
  };
}

async function resolveStoredOrLegacyDownload(assessmentId: string) {
  const assessment = await loadPdfAssignment(assessmentId);
  assertPdfAssignmentMode(assessment.deliveryMode);
  const state = await loadAssignmentFileState(assessmentId);
  const meta = selectAssignmentDownloadMeta(
    assessment,
    state.active,
    state.hasAnyRows,
  );
  if (!meta) throw assignmentFileMissingError();
  return resolveAssignmentPdfDownload(meta);
}

export async function resolveAdminAssignmentPdfDownload(assessmentId: string) {
  return withAssessmentSchemaReady(async () => {
    return resolveStoredOrLegacyDownload(assessmentId);
  });
}

export async function resolveStudentAssignmentPdfDownload(input: {
  studentId: string;
  role: UserRole;
  assessmentId: string;
}) {
  return withAssessmentSchemaReady(async () => {
    const assessment = await loadPdfAssignment(input.assessmentId);
    assertPdfAssignmentMode(assessment.deliveryMode);
    if (!assessment.isEnabled) {
      throw new AppError("ASSESSMENT_DISABLED", "التقييم غير مفعّل حالياً.", 403);
    }

    if (input.role !== UserRole.STUDENT) {
      throw new AppError("FORBIDDEN", "غير مصرح.", 403);
    }

    const course = await prisma.course.findUnique({
      where: { id: assessment.courseId },
      select: { id: true, status: true },
    });
    if (!course || course.status !== CourseStatus.PUBLISHED) {
      throw new AppError("NOT_FOUND", "الكورس غير متاح.", 404);
    }

    const enrollment = await prisma.enrollment.findFirst({
      where: {
        studentId: input.studentId,
        courseId: assessment.courseId,
        status: {
          in: [EnrollmentStatus.ACTIVE, EnrollmentStatus.COMPLETED],
        },
      },
      select: { id: true },
    });
    if (!enrollment) {
      throw new AppError(
        "FORBIDDEN",
        "يجب أن تكون مسجّلاً في هذا الكورس لتحميل ملف الاختبار.",
        403,
      );
    }

    return resolveStoredOrLegacyDownload(input.assessmentId);
  });
}
