import {
  AssessmentDeliveryMode,
  CourseStatus,
  EnrollmentStatus,
  UserRole,
} from "@prisma/client";
import type {
  AdminAssessmentAssignmentFilePatchBody,
  AdminAssessmentAssignmentFilesReorderBody,
  AdminAssessmentAssignmentFilesUploadBody,
} from "@studyhouse/shared";

import {
  adminAssignmentFileViews,
  assignmentFileRowToMeta,
  hasDownloadableAssignmentFiles,
  legacyAssignmentFileCreateData,
  loadAssignmentFileState,
  MAX_ACTIVE_ASSIGNMENT_FILES,
  MAX_ASSIGNMENT_FILES_PER_UPLOAD,
  studentAssignmentFileViews,
  type LegacyAssignmentMeta,
} from "../lib/assessmentAssignmentFiles.js";
import {
  assignmentFileMissingError,
  deleteAssessmentAssignmentPdfObject,
  openAssessmentAssignmentPdf,
} from "../lib/assessmentAssignmentPdfStorage.js";
import { storeAssessmentAssignmentPdf } from "../lib/assessmentAssignmentPdfStorage.js";
import { AppError } from "../lib/AppError.js";
import { prisma } from "../lib/prisma.js";
import { withAssessmentSchemaReady } from "./studentAssessment.service.js";
import type { AssignmentPdfDownload } from "./assessmentAssignmentPdf.service.js";

const assessmentFileSelect = {
  id: true,
  courseId: true,
  lessonId: true,
  scope: true,
  deliveryMode: true,
  isEnabled: true,
  assignmentPdfPath: true,
  assignmentPdfOriginalName: true,
  assignmentPdfUploadedAt: true,
  assignmentPdfSize: true,
  assignmentPdfProvider: true,
  assignmentPdfKey: true,
  assignmentPdfUrl: true,
  assignmentPdfMimeType: true,
} as const;

async function loadPdfAssessment(assessmentId: string) {
  const assessment = await prisma.assessment.findUnique({
    where: { id: assessmentId },
    select: assessmentFileSelect,
  });
  if (!assessment) {
    throw new AppError("NOT_FOUND", "التقييم غير موجود.", 404);
  }
  if (assessment.deliveryMode !== AssessmentDeliveryMode.PDF_ASSIGNMENT) {
    throw new AppError(
      "ASSESSMENT_INVALID",
      "رفع الملفات متاح فقط لاختبارات وضع ملف PDF.",
      400,
    );
  }
  if (
    assessment.scope !== "LESSON_QUIZ" &&
    assessment.scope !== "COURSE_FINAL"
  ) {
    throw new AppError("ASSESSMENT_INVALID", "نطاق التقييم غير مدعوم.", 400);
  }
  return assessment;
}

function toLegacyMeta(
  assessment: Awaited<ReturnType<typeof loadPdfAssessment>>,
): LegacyAssignmentMeta {
  return assessment;
}

async function listState(assessmentId: string) {
  const assessment = await loadPdfAssessment(assessmentId);
  const state = await loadAssignmentFileState(assessmentId);
  const files = adminAssignmentFileViews(
    toLegacyMeta(assessment),
    state.active,
    state.hasAnyRows,
  );
  return {
    assessment,
    state,
    files,
    hasAssignmentFiles: hasDownloadableAssignmentFiles(
      toLegacyMeta(assessment),
      state.active,
      state.hasAnyRows,
    ),
    missingCount: files.filter((file) => file.status === "missing").length,
  };
}

export async function listAdminAssignmentFiles(assessmentId: string) {
  return withAssessmentSchemaReady(async () => {
    const listed = await listState(assessmentId);
    return {
      assessmentId,
      files: listed.files,
      hasAssignmentFiles: listed.hasAssignmentFiles,
      missingCount: listed.missingCount,
    };
  });
}

export async function uploadAssessmentAssignmentFilesAdmin(
  assessmentId: string,
  body: AdminAssessmentAssignmentFilesUploadBody,
  uploadedById?: string | null,
) {
  return withAssessmentSchemaReady(async () => {
    const assessment = await loadPdfAssessment(assessmentId);
    if (body.files.length > MAX_ASSIGNMENT_FILES_PER_UPLOAD) {
      throw new AppError(
        "VALIDATION_ERROR",
        `يمكن رفع ${MAX_ASSIGNMENT_FILES_PER_UPLOAD} ملفات كحد أقصى في المرة الواحدة.`,
        400,
      );
    }

    const state = await loadAssignmentFileState(assessmentId);
    const legacyData =
      state.active.length === 0 && !state.hasAnyRows
        ? legacyAssignmentFileCreateData(toLegacyMeta(assessment))
        : null;
    const projected =
      state.active.length + (legacyData ? 1 : 0) + body.files.length;
    if (projected > MAX_ACTIVE_ASSIGNMENT_FILES) {
      throw new AppError(
        "VALIDATION_ERROR",
        `الحد الأقصى لملفات الاختبار هو ${MAX_ACTIVE_ASSIGNMENT_FILES}.`,
        400,
      );
    }

    if (legacyData) {
      await prisma.assessmentAssignmentFile.create({
        data: { ...legacyData, uploadedById: null },
      });
    }

    let sortOrder =
      state.active.reduce((max, row) => Math.max(max, row.sortOrder), -1) + 1;
    if (legacyData) sortOrder = Math.max(sortOrder, 1);

    let newest: Awaited<ReturnType<typeof storeAssessmentAssignmentPdf>> | null =
      null;
    for (const file of body.files) {
      const stored = await storeAssessmentAssignmentPdf({
        assessmentId,
        dataUrlOrBase64: file.fileBase64,
        originalFileName: file.fileName,
      });
      await prisma.assessmentAssignmentFile.create({
        data: {
          assessmentId,
          provider: stored.provider,
          key: stored.key,
          url: stored.url,
          originalFileName: stored.originalName,
          mimeType: stored.mimeType,
          size: stored.size,
          label: file.label?.trim() || null,
          sortOrder,
          isActive: true,
          uploadedById: uploadedById ?? null,
        },
      });
      sortOrder += 1;
      newest = stored;
    }

    if (newest) {
      await prisma.assessment.update({
        where: { id: assessmentId },
        data: {
          assignmentPdfPath: newest.relativePath,
          assignmentPdfOriginalName: newest.originalName,
          assignmentPdfUploadedAt: new Date(),
          assignmentPdfSize: newest.size,
          assignmentPdfProvider: newest.provider,
          assignmentPdfKey: newest.key,
          assignmentPdfUrl: newest.url,
          assignmentPdfMimeType: newest.mimeType,
        },
      });
    }

    return listAdminAssignmentFiles(assessmentId);
  });
}

async function openActiveFile(
  assessmentId: string,
  fileId: string,
): Promise<AssignmentPdfDownload> {
  const row = await prisma.assessmentAssignmentFile.findFirst({
    where: { id: fileId, assessmentId, isActive: true },
  });
  if (!row) {
    throw new AppError("NOT_FOUND", "الملف غير موجود.", 404);
  }
  const opened = await openAssessmentAssignmentPdf(assignmentFileRowToMeta(row));
  return {
    ...opened,
    downloadName: row.originalFileName || "assignment.pdf",
  };
}

export async function resolveAdminAssignmentFileDownload(
  assessmentId: string,
  fileId: string,
) {
  return withAssessmentSchemaReady(async () => {
    await loadPdfAssessment(assessmentId);
    return openActiveFile(assessmentId, fileId);
  });
}

async function assertStudentCanAccess(input: {
  studentId: string;
  role: UserRole;
  assessmentId: string;
}) {
  const assessment = await loadPdfAssessment(input.assessmentId);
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
      status: { in: [EnrollmentStatus.ACTIVE, EnrollmentStatus.COMPLETED] },
    },
    select: { id: true },
  });
  if (!enrollment) {
    throw new AppError(
      "FORBIDDEN",
      "يجب أن تكون مسجّلاً في هذا الكورس لتحميل ملفات الاختبار.",
      403,
    );
  }
  return assessment;
}

export async function listStudentAssignmentFiles(input: {
  studentId: string;
  role: UserRole;
  assessmentId: string;
}) {
  return withAssessmentSchemaReady(async () => {
    const assessment = await assertStudentCanAccess(input);
    const state = await loadAssignmentFileState(assessment.id);
    const files = studentAssignmentFileViews(
      toLegacyMeta(assessment),
      state.active,
      state.hasAnyRows,
    );
    return {
      assessmentId: assessment.id,
      files,
      hasAssignmentFiles: files.length > 0,
    };
  });
}

export async function resolveStudentAssignmentFileDownload(input: {
  studentId: string;
  role: UserRole;
  assessmentId: string;
  fileId: string;
}) {
  return withAssessmentSchemaReady(async () => {
    await assertStudentCanAccess(input);
    try {
      return await openActiveFile(input.assessmentId, input.fileId);
    } catch (err) {
      if (err instanceof AppError && err.code === "NOT_FOUND") {
        throw assignmentFileMissingError();
      }
      throw err;
    }
  });
}

export async function updateAdminAssignmentFile(
  assessmentId: string,
  fileId: string,
  body: AdminAssessmentAssignmentFilePatchBody,
) {
  return withAssessmentSchemaReady(async () => {
    await loadPdfAssessment(assessmentId);
    const row = await prisma.assessmentAssignmentFile.findFirst({
      where: { id: fileId, assessmentId, isActive: true },
      select: { id: true },
    });
    if (!row) throw new AppError("NOT_FOUND", "الملف غير موجود.", 404);
    await prisma.assessmentAssignmentFile.update({
      where: { id: fileId },
      data: { label: body.label?.trim() || null },
    });
    return listAdminAssignmentFiles(assessmentId);
  });
}

export async function deactivateAdminAssignmentFile(
  assessmentId: string,
  fileId: string,
) {
  return withAssessmentSchemaReady(async () => {
    await loadPdfAssessment(assessmentId);
    const row = await prisma.assessmentAssignmentFile.findFirst({
      where: { id: fileId, assessmentId, isActive: true },
    });
    if (!row) throw new AppError("NOT_FOUND", "الملف غير موجود.", 404);
    await prisma.assessmentAssignmentFile.update({
      where: { id: fileId },
      data: { isActive: false },
    });
    await deleteAssessmentAssignmentPdfObject(assignmentFileRowToMeta(row));
    return listAdminAssignmentFiles(assessmentId);
  });
}

export async function reorderAdminAssignmentFiles(
  assessmentId: string,
  body: AdminAssessmentAssignmentFilesReorderBody,
) {
  return withAssessmentSchemaReady(async () => {
    await loadPdfAssessment(assessmentId);
    const state = await loadAssignmentFileState(assessmentId);
    const activeIds = state.active.map((row) => row.id);
    const sameSet =
      body.fileIds.length === activeIds.length &&
      body.fileIds.every((id) => activeIds.includes(id));
    if (!sameSet) {
      throw new AppError(
        "VALIDATION_ERROR",
        "ترتيب الملفات يجب أن يشمل كل الملفات الحالية.",
        400,
      );
    }
    await prisma.$transaction(
      body.fileIds.map((id, index) =>
        prisma.assessmentAssignmentFile.update({
          where: { id },
          data: { sortOrder: index },
        }),
      ),
    );
    return listAdminAssignmentFiles(assessmentId);
  });
}
