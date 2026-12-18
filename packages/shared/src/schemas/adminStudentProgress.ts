import { z } from "zod";

export const adminStudentEnrollmentProgressParamsSchema = z.object({
  studentId: z.string().cuid(),
  enrollmentId: z.string().cuid(),
});

export const adminStudentLessonProgressParamsSchema = z.object({
  studentId: z.string().cuid(),
  enrollmentId: z.string().cuid(),
  lessonId: z.string().cuid(),
});

export const adminProgressReasonBodySchema = z.object({
  reason: z
    .string()
    .trim()
    .min(5, "اكتب سبباً واضحاً (5 أحرف على الأقل).")
    .max(500),
});

export type AdminProgressReasonBody = z.infer<
  typeof adminProgressReasonBodySchema
>;

export const adminFinalAssessmentEligibilitySchema = z.enum([
  "available_normally",
  "available_by_override",
  "locked_prerequisites",
  "submitted",
  "no_final_assessment",
  "unpublished_or_disabled",
  "enrollment_inactive",
]);

export type AdminFinalAssessmentEligibility = z.infer<
  typeof adminFinalAssessmentEligibilitySchema
>;
