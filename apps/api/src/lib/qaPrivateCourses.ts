import { CourseStatus, type Prisma } from "@prisma/client";

/**
 * Private QA courses: ARCHIVED courses (never listed, searched, sold or counted publicly) that an
 * enrolled student may still open, so production acceptance tests can run without a public course.
 * Configured with QA_PRIVATE_COURSE_IDS (comma-separated course ids). Empty by default: no effect.
 */
export function qaPrivateCourseIds(): string[] {
  return (process.env.QA_PRIVATE_COURSE_IDS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

/** Course filter for student learning access: published, or an allowlisted archived QA course. */
export function studentCourseWhere(): Prisma.CourseWhereInput {
  const ids = qaPrivateCourseIds();
  if (!ids.length) return { status: CourseStatus.PUBLISHED };
  return { OR: [{ status: CourseStatus.PUBLISHED }, { status: CourseStatus.ARCHIVED, id: { in: ids } }] };
}

export function studentCanAccessCourse(course: { id: string; status: CourseStatus | string }): boolean {
  if (course.status === CourseStatus.PUBLISHED) return true;
  return course.status === CourseStatus.ARCHIVED && qaPrivateCourseIds().includes(course.id);
}
