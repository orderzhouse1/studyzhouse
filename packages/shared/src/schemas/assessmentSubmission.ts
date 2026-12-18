import { z } from "zod";

export const assessmentSubmissionUiStatusSchema = z.enum([
  "not_submitted",
  "submitted",
  "under_review",
  "reviewed",
  "passed",
  "failed",
]);

export type AssessmentSubmissionUiStatus = z.infer<
  typeof assessmentSubmissionUiStatusSchema
>;

export const assessmentSubmissionReviewStatusSchema = z.enum([
  "SUBMITTED",
  "UNDER_REVIEW",
  "REVIEWED",
  "PASSED",
  "FAILED",
]);

export type AssessmentSubmissionReviewStatusInput = z.infer<
  typeof assessmentSubmissionReviewStatusSchema
>;

const optionalText = z
  .string()
  .trim()
  .max(50_000)
  .optional()
  .nullable()
  .transform((v) => (v && v.length > 0 ? v : undefined));

const optionalFileBase64 = z
  .string()
  .trim()
  .min(22)
  .max(30_000_000)
  .optional()
  .nullable()
  .transform((v) => (v && v.length > 0 ? v : undefined));

export const assessmentSubmissionUpsertBodySchema = z
  .object({
    submissionText: optionalText,
    submissionFileBase64: optionalFileBase64,
    submissionFileName: z.string().trim().max(255).optional().nullable(),
    aiEvaluationText: optionalText,
    aiEvaluationFileBase64: optionalFileBase64,
    aiEvaluationFileName: z.string().trim().max(255).optional().nullable(),
  })
  .superRefine((data, ctx) => {
    const hasAnswer =
      Boolean(data.submissionText) || Boolean(data.submissionFileBase64);
    const hasAi =
      Boolean(data.aiEvaluationText) || Boolean(data.aiEvaluationFileBase64);
    if (!hasAnswer) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "أضف حل الاختبار كنص أو ملف.",
        path: ["submissionText"],
      });
    }
    if (!hasAi) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "أضف نتيجة تقييم الذكاء الاصطناعي كنص أو ملف.",
        path: ["aiEvaluationText"],
      });
    }
  });

export type AssessmentSubmissionUpsertBody = z.infer<
  typeof assessmentSubmissionUpsertBodySchema
>;

export const assessmentSubmissionIdParamsSchema = z.object({
  submissionId: z.string().cuid(),
});

export const assessmentSubmissionFileKindParamsSchema = z.object({
  submissionId: z.string().cuid(),
  kind: z.enum(["submission", "ai"]),
});

export const superAdminAssessmentSubmissionsStudentsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
  search: z.string().trim().max(200).optional(),
  reviewStatus: assessmentSubmissionReviewStatusSchema.optional(),
});

export type SuperAdminAssessmentSubmissionsStudentsQuery = z.infer<
  typeof superAdminAssessmentSubmissionsStudentsQuerySchema
>;

export const superAdminAssessmentSubmissionStudentParamsSchema = z.object({
  userId: z.string().cuid(),
});

export const superAdminAssessmentSubmissionReviewBodySchema = z.object({
  reviewStatus: assessmentSubmissionReviewStatusSchema,
  reviewerNotes: z
    .string()
    .trim()
    .max(10_000)
    .optional()
    .nullable()
    .transform((v) => (v && v.length > 0 ? v : null)),
});

export type SuperAdminAssessmentSubmissionReviewBody = z.infer<
  typeof superAdminAssessmentSubmissionReviewBodySchema
>;
