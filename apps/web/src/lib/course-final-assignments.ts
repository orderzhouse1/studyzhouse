/**
 * Web helpers for course final assignment cards.
 * File bytes are never under public/ — downloads go through protected API routes.
 */

export {
  adminFinalAssignmentDownloadPath,
  getCourseFinalAssignmentByCourseId,
  getCourseFinalAssignmentBySlug,
  studentFinalAssignmentDownloadPath,
  type CourseFinalAssignmentMeta as CourseFinalAssignment,
} from "@studyhouse/shared";
