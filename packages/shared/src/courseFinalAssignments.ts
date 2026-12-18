/**
 * Course final assignment registry (download-only project briefs).
 * Files live under apps/api/private/course-assets/ — never under web/public.
 * TODO(Assessment/Assignment): replace with proper submission system.
 */

export type CourseFinalAssignmentMeta = {
  courseId: string;
  courseSlug: string;
  courseTitleAr: string;
  displayNameAr: string;
  descriptionAr: string;
  fileName: string;
  /** Relative path under apps/api/private/course-assets/ */
  relativePrivatePath: string;
};

const BY_SLUG: Record<string, CourseFinalAssignmentMeta> = {
  "mswdh-kwrs-18": {
    courseId: "cmpi2fjew008jr00yye5pqi3x",
    courseSlug: "mswdh-kwrs-18",
    courseTitleAr: "دورة  2024 - كتابة المحتوى باللغة العربية",
    displayNameAr: "الاختبار النهائي - دورة كتابة المحتوى الأساسية",
    descriptionAr:
      "ملف الاختبار النهائي الخاص بالدورة. يتضمن تعليمات إعداد البحث الأكاديمي النهائي، الموضوعات المتاحة، شكل البحث، ومعايير التقييم.",
    fileName: "content-writing-final-assignment.pdf",
    relativePrivatePath:
      "mswdh-kwrs-18/content-writing-final-assignment.pdf",
  },
};

export function getCourseFinalAssignmentBySlug(
  slug: string,
): CourseFinalAssignmentMeta | null {
  return BY_SLUG[slug] ?? null;
}

export function getCourseFinalAssignmentByCourseId(
  courseId: string,
): CourseFinalAssignmentMeta | null {
  return (
    Object.values(BY_SLUG).find((a) => a.courseId === courseId) ?? null
  );
}

export function studentFinalAssignmentDownloadPath(slug: string): string {
  return `/student/courses/${encodeURIComponent(slug)}/final-assignment/download`;
}

export function adminFinalAssignmentDownloadPath(courseId: string): string {
  return `/admin/courses/${encodeURIComponent(courseId)}/final-assignment/download`;
}
