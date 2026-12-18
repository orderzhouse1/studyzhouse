import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  CourseStatus,
  EnrollmentStatus,
  UserRole,
} from "@prisma/client";
import {
  getCourseFinalAssignmentByCourseId,
  getCourseFinalAssignmentBySlug,
  type CourseFinalAssignmentMeta,
} from "@studyhouse/shared";

import { AppError } from "../lib/AppError.js";
import { prisma } from "../lib/prisma.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export function getPrivateCourseAssetsDir(): string {
  return path.resolve(__dirname, "../../private/course-assets");
}

export function resolveFinalAssignmentAbsolutePath(
  meta: CourseFinalAssignmentMeta,
): string {
  const root = getPrivateCourseAssetsDir();
  const absolute = path.resolve(root, meta.relativePrivatePath);
  const normalizedRoot = path.normalize(root + path.sep);
  const normalizedAbs = path.normalize(absolute);
  if (!normalizedAbs.startsWith(normalizedRoot)) {
    throw new AppError("NOT_FOUND", "الملف غير موجود.", 404);
  }
  return normalizedAbs;
}

function ensureFileExists(
  meta: CourseFinalAssignmentMeta,
): { meta: CourseFinalAssignmentMeta; absolutePath: string } {
  const absolutePath = resolveFinalAssignmentAbsolutePath(meta);
  if (!fs.existsSync(absolutePath)) {
    throw new AppError("NOT_FOUND", "ملف الاختبار غير متوفر حالياً.", 404);
  }
  return { meta, absolutePath };
}

export async function assertCanDownloadFinalAssignment(input: {
  userId: string;
  role: UserRole;
  courseSlug: string;
}): Promise<{ meta: CourseFinalAssignmentMeta; absolutePath: string }> {
  const meta = getCourseFinalAssignmentBySlug(input.courseSlug);
  if (!meta) {
    throw new AppError("NOT_FOUND", "لا يوجد اختبار نهائي لهذا الكورس.", 404);
  }

  const course = await prisma.course.findFirst({
    where: { slug: input.courseSlug },
    select: { id: true, slug: true, status: true },
  });

  if (!course || course.slug !== meta.courseSlug) {
    throw new AppError("NOT_FOUND", "الكورس غير موجود.", 404);
  }

  if (input.role === UserRole.ADMIN || input.role === UserRole.SUPER_ADMIN) {
    return ensureFileExists(meta);
  }

  if (input.role !== UserRole.STUDENT) {
    throw new AppError("FORBIDDEN", "غير مصرح.", 403);
  }

  if (course.status !== CourseStatus.PUBLISHED) {
    throw new AppError("NOT_FOUND", "الكورس غير متاح.", 404);
  }

  const enrollment = await prisma.enrollment.findFirst({
    where: {
      studentId: input.userId,
      courseId: course.id,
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

  return ensureFileExists(meta);
}

export async function assertCanDownloadFinalAssignmentByCourseId(input: {
  userId: string;
  role: UserRole;
  courseId: string;
}): Promise<{ meta: CourseFinalAssignmentMeta; absolutePath: string }> {
  if (input.role !== UserRole.ADMIN && input.role !== UserRole.SUPER_ADMIN) {
    throw new AppError("FORBIDDEN", "غير مصرح.", 403);
  }

  const meta = getCourseFinalAssignmentByCourseId(input.courseId);
  if (!meta) {
    throw new AppError("NOT_FOUND", "لا يوجد اختبار نهائي لهذا الكورس.", 404);
  }

  const course = await prisma.course.findUnique({
    where: { id: input.courseId },
    select: { id: true, slug: true },
  });
  if (!course || course.slug !== meta.courseSlug) {
    throw new AppError("NOT_FOUND", "الكورس غير موجود.", 404);
  }

  return ensureFileExists(meta);
}
