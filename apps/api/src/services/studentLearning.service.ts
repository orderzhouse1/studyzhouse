import type { Course, CourseSection, Lesson } from "@prisma/client";
import {
  CourseStatus,
  EnrollmentStatus,
  LessonStatus,
  PracticalAssignmentStatus,
  Prisma,
} from "@prisma/client";

import { AppError } from "../lib/AppError.js";
import { prisma } from "../lib/prisma.js";
import { studentCourseWhere } from "../lib/qaPrivateCourses.js";

export type FlatLessonRef = {
  lesson: Lesson;
  sectionId: string | null;
  sectionTitle: string | null;
  globalIndex: number;
};

export function flattenPublishedLessons(
  sections: (CourseSection & { lessons: Lesson[] })[],
  orphanLessons: Lesson[],
): FlatLessonRef[] {
  const out: FlatLessonRef[] = [];
  let idx = 0;
  for (const sec of sections) {
    const published = sec.lessons.filter(
      (l) => l.status === LessonStatus.PUBLISHED,
    );
    for (const lesson of published.sort((a, b) => a.sortOrder - b.sortOrder)) {
      out.push({
        lesson,
        sectionId: sec.id,
        sectionTitle: sec.title,
        globalIndex: idx++,
      });
    }
  }
  const orphans = orphanLessons
    .filter((l) => l.status === LessonStatus.PUBLISHED)
    .sort((a, b) => a.sortOrder - b.sortOrder);
  for (const lesson of orphans) {
    out.push({
      lesson,
      sectionId: null,
      sectionTitle: null,
      globalIndex: idx++,
    });
  }
  return out;
}

/**
 * Passing the final sets an enrollment to COMPLETED. Courses with practical tasks or a qualification policy
 * must stay open after that, otherwise a student who passes the final early can never submit the tasks.
 * Other courses keep their existing behaviour.
 */
export async function completedEnrollmentKeepsAccess(courseId: string): Promise<boolean> {
  const [policy, task] = await Promise.all([
    prisma.courseQualificationPolicy.findFirst({ where: { courseId, enabled: true }, select: { id: true } }),
    prisma.practicalAssignment.findFirst({ where: { courseId, status: PracticalAssignmentStatus.PUBLISHED }, select: { id: true } }),
  ]);
  return !!policy || !!task;
}

export async function assertStudentEnrollmentForPublishedCourse(
  studentId: string,
  courseId: string,
): Promise<{
  enrollment: Prisma.EnrollmentGetPayload<object>;
  course: Course;
}> {
  const course = await prisma.course.findFirst({
    where: { id: courseId, ...studentCourseWhere() },
  });
  if (!course) {
    throw new AppError("NOT_FOUND", "الكورس غير متاح أو غير منشور.", 404);
  }

  const enrollment = await prisma.enrollment.findFirst({
    where: {
      studentId,
      courseId,
      status: { in: [EnrollmentStatus.ACTIVE, EnrollmentStatus.COMPLETED] },
    },
  });
  if (
    !enrollment ||
    (enrollment.status === EnrollmentStatus.COMPLETED && !(await completedEnrollmentKeepsAccess(courseId)))
  ) {
    throw new AppError(
      "FORBIDDEN",
      "أنت غير مسجّل في هذا الكورس.",
      403,
    );
  }

  return { enrollment, course };
}

export async function countPublishedLessons(courseId: string): Promise<number> {
  return prisma.lesson.count({
    where: { courseId, status: LessonStatus.PUBLISHED },
  });
}

export async function updateEnrollmentProgressPercent(
  enrollmentId: string,
  courseId: string,
): Promise<number> {
  const enrollment = await prisma.enrollment.findUnique({
    where: { id: enrollmentId },
  });
  if (!enrollment) return 0;

  const total = await countPublishedLessons(courseId);
  if (total === 0) {
    await prisma.enrollment.update({
      where: { id: enrollmentId },
      data: { progressPercent: 0 },
    });
    return 0;
  }
  const completed = await prisma.lessonProgress.count({
    where: { enrollmentId, isCompleted: true },
  });
  const pct = Math.min(100, Math.round((completed / total) * 100));
  const allDone = completed >= total && total > 0;

  await prisma.enrollment.update({
    where: { id: enrollmentId },
    data: {
      progressPercent: pct,
      startedAt: enrollment.startedAt ?? new Date(),
      ...(allDone ? { completedAt: new Date() } : {}),
    },
  });
  return pct;
}
