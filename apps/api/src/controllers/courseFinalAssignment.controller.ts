import type { Request, Response } from "express";
import fs from "node:fs";

import { UserRole } from "@prisma/client";
import {
  adminCourseParamsSchema,
  studentCourseSlugParamsSchema,
} from "@studyhouse/shared";

import { AppError } from "../lib/AppError.js";
import {
  assertCanDownloadFinalAssignment,
  assertCanDownloadFinalAssignmentByCourseId,
} from "../services/courseFinalAssignment.service.js";

function requireAuthUser(req: Request): { userId: string; role: UserRole } {
  const auth = req.auth;
  if (!auth) {
    throw new AppError("UNAUTHORIZED", "يجب تسجيل الدخول.", 401);
  }
  return { userId: auth.userId, role: auth.role };
}

function streamPdf(
  res: Response,
  absolutePath: string,
  fileName: string,
): Promise<void> {
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader(
    "Content-Disposition",
    `attachment; filename="${fileName}"; filename*=UTF-8''${encodeURIComponent(fileName)}`,
  );
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");

  return new Promise<void>((resolve, reject) => {
    const stream = fs.createReadStream(absolutePath);
    stream.on("error", () => {
      reject(new AppError("NOT_FOUND", "تعذّر قراءة ملف الاختبار.", 404));
    });
    stream.on("end", () => resolve());
    stream.pipe(res);
  });
}

/** Student: GET /student/courses/:courseSlug/final-assignment/download */
export async function downloadCourseFinalAssignmentStudentHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const { userId, role } = requireAuthUser(req);
  const { courseSlug } = studentCourseSlugParamsSchema.parse(req.params);
  const { meta, absolutePath } = await assertCanDownloadFinalAssignment({
    userId,
    role,
    courseSlug,
  });
  await streamPdf(res, absolutePath, meta.fileName);
}

/** Admin: GET /admin/courses/:courseId/final-assignment/download */
export async function downloadCourseFinalAssignmentAdminHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const { userId, role } = requireAuthUser(req);
  const { courseId } = adminCourseParamsSchema.parse(req.params);
  const { meta, absolutePath } =
    await assertCanDownloadFinalAssignmentByCourseId({
      userId,
      role,
      courseId,
    });
  await streamPdf(res, absolutePath, meta.fileName);
}
