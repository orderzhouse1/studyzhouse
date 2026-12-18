import { z } from "zod";

import { MAX_PAGE_SIZE } from "../constants";
import { paginationQuerySchema } from "./pagination";

export const assessmentQuestionTypeSchema = z.enum([
  "MULTIPLE_CHOICE_SINGLE",
  "TRUE_FALSE",
]);

export type AssessmentQuestionTypeInput = z.infer<
  typeof assessmentQuestionTypeSchema
>;

export const assessmentScopeSchema = z.enum(["LESSON_QUIZ", "COURSE_FINAL"]);

export const assessmentDeliveryModeSchema = z.enum(["QUIZ", "PDF_ASSIGNMENT"]);

export type AssessmentDeliveryModeInput = z.infer<
  typeof assessmentDeliveryModeSchema
>;

export const adminAssessmentIdParamsSchema = z.object({
  assessmentId: z.string().cuid(),
});

export const adminAssessmentQuestionIdParamsSchema = z.object({
  questionId: z.string().cuid(),
});

export const adminAssessmentChoiceIdParamsSchema = z.object({
  choiceId: z.string().cuid(),
});

export const adminLessonIdParamsSchema = z.object({
  lessonId: z.string().cuid(),
});

const passingScoreSchema = z.coerce.number().int().min(0).max(100);
const maxAttemptsSchema = z.coerce.number().int().min(1).max(50);
const timeLimitSchema = z.coerce.number().int().min(1).max(600).nullable();

/** Shared configurable fields for create/update (scope set by endpoint). */
export const adminAssessmentConfigBodySchema = z.object({
  title: z.string().trim().min(2, "عنوان التقييم قصير جدًا.").max(200),
  description: z.string().trim().max(8000).nullable().optional(),
  deliveryMode: assessmentDeliveryModeSchema.optional(),
  passingScore: passingScoreSchema.optional(),
  maxAttempts: maxAttemptsSchema.optional(),
  timeLimitMinutes: timeLimitSchema.optional(),
  randomizeQuestions: z.boolean().optional(),
  randomizeChoices: z.boolean().optional(),
  showResultImmediately: z.boolean().optional(),
  allowAnswerReview: z.boolean().optional(),
  blocksLessonCompletion: z.boolean().optional(),
  isRequiredForCourseProgress: z.boolean().optional(),
  assignmentInstructions: z.string().trim().max(8000).nullable().optional(),
  selfEvaluationEnabled: z.boolean().optional(),
  requiresStudentConfirmation: z.boolean().optional(),
  /** Enable in-app Gemini evaluator for this PDF assessment (requires global flag). */
  geminiEvaluationEnabled: z.boolean().optional(),
  geminiMaxEvaluationsPerStudent: z.coerce
    .number()
    .int()
    .min(1)
    .max(20)
    .optional(),
  /**
   * Enabling is validated server-side (structure rules). Prefer using
   * PATCH .../status for enable/disable after questions exist.
   */
  isEnabled: z.boolean().optional(),
});

export type AdminAssessmentConfigBody = z.infer<
  typeof adminAssessmentConfigBodySchema
>;

export const adminCourseFinalUpsertBodySchema =
  adminAssessmentConfigBodySchema.extend({
    title: z
      .string()
      .trim()
      .min(2, "عنوان الامتحان النهائي قصير جدًا.")
      .max(200)
      .optional(),
  });

export type AdminCourseFinalUpsertBody = z.infer<
  typeof adminCourseFinalUpsertBodySchema
>;

export const adminLessonQuizUpsertBodySchema =
  adminAssessmentConfigBodySchema.extend({
    title: z
      .string()
      .trim()
      .min(2, "عنوان اختبار الدرس قصير جدًا.")
      .max(200)
      .optional(),
  });

export type AdminLessonQuizUpsertBody = z.infer<
  typeof adminLessonQuizUpsertBodySchema
>;

export const adminAssessmentPatchBodySchema = adminAssessmentConfigBodySchema
  .partial()
  .refine((data) => Object.keys(data).length > 0, {
    message: "يجب إرسال حقل واحد على الأقل للتحديث.",
  });

export type AdminAssessmentPatchBody = z.infer<
  typeof adminAssessmentPatchBodySchema
>;

export const adminAssessmentStatusBodySchema = z.object({
  isEnabled: z.boolean(),
});

export type AdminAssessmentStatusBody = z.infer<
  typeof adminAssessmentStatusBodySchema
>;

export const adminAssessmentPdfUploadBodySchema = z.object({
  fileBase64: z
    .string()
    .trim()
    .min(32, "ملف PDF غير صالح.")
    .max(20_000_000, "ملف PDF كبير جداً."),
  fileName: z.string().trim().min(1).max(255).optional(),
});

export type AdminAssessmentPdfUploadBody = z.infer<
  typeof adminAssessmentPdfUploadBodySchema
>;

export const adminAssessmentAssignmentFileParamsSchema = z.object({
  assessmentId: z.string().cuid(),
  fileId: z.string().cuid(),
});

export const adminAssessmentAssignmentFilesUploadBodySchema = z.object({
  files: z
    .array(
      z.object({
        fileBase64: z
          .string()
          .trim()
          .min(32, "ملف PDF غير صالح.")
          .max(20_000_000, "ملف PDF كبير جداً."),
        fileName: z.string().trim().min(1).max(255).optional(),
        label: z.string().trim().max(200).nullable().optional(),
      }),
    )
    .min(1, "اختر ملفاً واحداً على الأقل.")
    .max(10, "يمكن رفع 10 ملفات كحد أقصى في المرة الواحدة."),
});

export type AdminAssessmentAssignmentFilesUploadBody = z.infer<
  typeof adminAssessmentAssignmentFilesUploadBodySchema
>;

export const adminAssessmentAssignmentFilePatchBodySchema = z.object({
  label: z.string().trim().max(200).nullable(),
});

export type AdminAssessmentAssignmentFilePatchBody = z.infer<
  typeof adminAssessmentAssignmentFilePatchBodySchema
>;

export const adminAssessmentAssignmentFilesReorderBodySchema = z.object({
  fileIds: z.array(z.string().cuid()).min(1).max(20),
});

export type AdminAssessmentAssignmentFilesReorderBody = z.infer<
  typeof adminAssessmentAssignmentFilesReorderBodySchema
>;

export const adminAssessmentAuditorPromptPatchBodySchema = z.object({
  promptText: z
    .string()
    .trim()
    .min(20, "نص البرومت قصير جداً.")
    .max(20_000, "نص البرومت طويل جداً."),
});

export type AdminAssessmentAuditorPromptPatchBody = z.infer<
  typeof adminAssessmentAuditorPromptPatchBodySchema
>;

export const adminAssessmentQuestionCreateBodySchema = z.object({
  questionText: z.string().trim().min(2, "نص السؤال قصير جدًا.").max(4000),
  questionType: assessmentQuestionTypeSchema,
  points: z.coerce.number().int().min(1).max(100).optional(),
  sortOrder: z.coerce.number().int().min(0).optional(),
  explanation: z.string().trim().max(4000).nullable().optional(),
  isActive: z.boolean().optional(),
  choices: z
    .array(
      z.object({
        choiceText: z.string().trim().min(1).max(2000),
        isCorrect: z.boolean().optional(),
        sortOrder: z.coerce.number().int().min(0).optional(),
      }),
    )
    .min(2)
    .max(10)
    .optional(),
});

export type AdminAssessmentQuestionCreateBody = z.infer<
  typeof adminAssessmentQuestionCreateBodySchema
>;

export const adminAssessmentQuestionPatchBodySchema = z
  .object({
    questionText: z.string().trim().min(2).max(4000).optional(),
    questionType: assessmentQuestionTypeSchema.optional(),
    points: z.coerce.number().int().min(1).max(100).optional(),
    sortOrder: z.coerce.number().int().min(0).optional(),
    explanation: z.string().trim().max(4000).nullable().optional(),
    isActive: z.boolean().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "يجب إرسال حقل واحد على الأقل للتحديث.",
  });

export type AdminAssessmentQuestionPatchBody = z.infer<
  typeof adminAssessmentQuestionPatchBodySchema
>;

export const adminAssessmentChoiceCreateBodySchema = z.object({
  choiceText: z.string().trim().min(1).max(2000),
  isCorrect: z.boolean().optional(),
  sortOrder: z.coerce.number().int().min(0).optional(),
});

export type AdminAssessmentChoiceCreateBody = z.infer<
  typeof adminAssessmentChoiceCreateBodySchema
>;

export const adminAssessmentChoicePatchBodySchema = z
  .object({
    choiceText: z.string().trim().min(1).max(2000).optional(),
    isCorrect: z.boolean().optional(),
    sortOrder: z.coerce.number().int().min(0).optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "يجب إرسال حقل واحد على الأقل للتحديث.",
  });

export type AdminAssessmentChoicePatchBody = z.infer<
  typeof adminAssessmentChoicePatchBodySchema
>;

export const adminAssessmentReorderBodySchema = z.object({
  orderedQuestionIds: z.array(z.string().cuid()).min(1),
  /**
   * Optional per-question choice order. Keys are questionIds.
   */
  choiceOrders: z
    .record(z.string().cuid(), z.array(z.string().cuid()).min(1))
    .optional(),
});

export type AdminAssessmentReorderBody = z.infer<
  typeof adminAssessmentReorderBodySchema
>;

export const adminAssessmentAttemptIdParamsSchema = z.object({
  attemptId: z.string().cuid(),
});

export const adminAssessmentAttemptsQuerySchema = paginationQuerySchema
  .extend({
    studentId: z.string().cuid().optional(),
    status: z
      .enum([
        "IN_PROGRESS",
        "SUBMITTED",
        "PASSED",
        "FAILED",
        "EXPIRED",
        "CANCELLED",
      ])
      .optional(),
    passed: z
      .enum(["true", "false"])
      .optional()
      .transform((v) =>
        v === undefined ? undefined : v === "true" ? true : false,
      ),
    dateFrom: z.coerce.date().optional(),
    dateTo: z.coerce.date().optional(),
    /** Alias for pageSize used by some admin clients */
    limit: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).optional(),
  })
  .transform((q) => ({
    page: q.page,
    pageSize: q.limit ?? q.pageSize,
    studentId: q.studentId,
    status: q.status,
    passed: q.passed,
    dateFrom: q.dateFrom,
    dateTo: q.dateTo,
  }));

export type AdminAssessmentAttemptsQuery = z.infer<
  typeof adminAssessmentAttemptsQuerySchema
>;

export const adminAssessmentOverrideActionSchema = z.enum([
  "MARK_PASSED",
  "MARK_FAILED",
  "GRANT_EXTRA_ATTEMPT",
  "CANCEL_ATTEMPT",
  "MARK_COURSE_COMPLETED",
]);

export const adminAssessmentOverrideBodySchema = z.object({
  action: adminAssessmentOverrideActionSchema,
  reason: z
    .string()
    .trim()
    .min(5, "سبب التعديل مطلوب ويجب أن يكون واضحاً.")
    .max(2000),
  note: z.string().trim().max(4000).optional(),
});

export type AdminAssessmentOverrideBody = z.infer<
  typeof adminAssessmentOverrideBodySchema
>;
