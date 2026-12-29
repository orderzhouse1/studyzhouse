import { CourseStatus, type Prisma } from "@prisma/client";

/**
 * Courses anyone may find, open the public page of, or buy. A professional track is published for learners who come
 * through OrderzHouse or an administrator; it is neither listed nor sold unless PROFESSIONAL_TRACK_PUBLIC_SALES=true.
 * Learners who are already enrolled are not affected: learning access uses studentCourseWhere().
 */
export function publicCourseWhere(): Prisma.CourseWhereInput {
  if (process.env.PROFESSIONAL_TRACK_PUBLIC_SALES === "true") return { status: CourseStatus.PUBLISHED };
  return { status: CourseStatus.PUBLISHED, NOT: { qualificationPolicy: { is: { professionalTrack: true } } } };
}
