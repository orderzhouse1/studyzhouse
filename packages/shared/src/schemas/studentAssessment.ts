import { z } from "zod";

export const studentCourseIdParamsSchema = z.object({
  courseId: z.string().cuid(),
});

export const assessmentIdParamsSchema = z.object({
  assessmentId: z.string().cuid(),
});

export const assessmentAttemptIdParamsSchema = z.object({
  attemptId: z.string().cuid(),
});

export const assessmentSubmitAnswerSchema = z
  .object({
    questionId: z.string().cuid(),
    selectedChoiceIds: z.array(z.string().cuid()).min(1).max(20),
  })
  .superRefine((data, ctx) => {
    // v1 objective types expect exactly one selected choice
    if (data.selectedChoiceIds.length !== 1) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "يجب اختيار إجابة واحدة فقط لهذا النوع من الأسئلة.",
        path: ["selectedChoiceIds"],
      });
    }
  });

export const assessmentSubmitBodySchema = z.object({
  answers: z.array(assessmentSubmitAnswerSchema).min(1),
});

export type AssessmentSubmitBody = z.infer<typeof assessmentSubmitBodySchema>;
export type AssessmentSubmitAnswer = z.infer<
  typeof assessmentSubmitAnswerSchema
>;

/** Student-facing assessment availability / attempt status for UI mapping. */
export const studentAssessmentUiStatusSchema = z.enum([
  "locked",
  "available",
  "in_progress",
  "passed",
  "failed",
  "exhausted_attempts",
  "disabled",
  "not_configured",
]);

export type StudentAssessmentUiStatus = z.infer<
  typeof studentAssessmentUiStatusSchema
>;

export const assessmentAttemptStatusSchema = z.enum([
  "IN_PROGRESS",
  "SUBMITTED",
  "PASSED",
  "FAILED",
  "EXPIRED",
  "CANCELLED",
]);

export const studentAssessmentChoicePublicSchema = z.object({
  id: z.string(),
  choiceText: z.string(),
  sortOrder: z.number().int(),
});

export const studentAssessmentQuestionPublicSchema = z.object({
  id: z.string(),
  questionText: z.string(),
  questionType: z.enum(["MULTIPLE_CHOICE_SINGLE", "TRUE_FALSE"]),
  points: z.number().int(),
  sortOrder: z.number().int(),
  choices: z.array(studentAssessmentChoicePublicSchema),
});

export const studentAssessmentProgressItemSchema = z.object({
  lessonId: z.string().nullable(),
  assessmentId: z.string(),
  scope: z.enum(["LESSON_QUIZ", "COURSE_FINAL"]),
  deliveryMode: z.enum(["QUIZ", "PDF_ASSIGNMENT"]).optional(),
  title: z.string(),
  isEnabled: z.boolean(),
  isLocked: z.boolean(),
  lockReason: z.string().nullable(),
  attemptsUsed: z.number().int(),
  attemptsRemaining: z.number().int(),
  bestScore: z.number().int().nullable(),
  passed: z.boolean(),
  latestAttemptStatus: assessmentAttemptStatusSchema.nullable(),
  uiStatus: studentAssessmentUiStatusSchema,
  blocksLessonCompletion: z.boolean().optional(),
  isRequiredForCourseProgress: z.boolean().optional(),
  /** Present when an IN_PROGRESS attempt exists (API v1). */
  inProgressAttemptId: z.string().nullable().optional(),
  hasAssignmentPdf: z.boolean().optional(),
  hasAssignmentFiles: z.boolean().optional(),
  assignmentFiles: z
    .array(
      z.object({
        id: z.string().nullable(),
        source: z.enum(["stored", "legacy"]),
        originalFileName: z.string(),
        label: z.string().nullable(),
        size: z.number().int().nullable(),
      }),
    )
    .optional(),
  selfEvaluationEnabled: z.boolean().optional(),
  requiresStudentConfirmation: z.boolean().optional(),
  assignmentInstructions: z.string().nullable().optional(),
  /** When true, student UI prefers in-app Gemini over external ChatGPT. */
  geminiEvaluationEnabled: z.boolean().optional(),
  geminiMaxEvaluationsPerStudent: z.number().int().optional(),
  /** PDF/text submission lifecycle for the current student. */
  submissionStatus: z
    .enum([
      "not_submitted",
      "submitted",
      "under_review",
      "reviewed",
      "passed",
      "failed",
    ])
    .optional(),
  hasSubmission: z.boolean().optional(),
  submissionId: z.string().nullable().optional(),
});

export const studentAssessmentProgressResponseSchema = z.object({
  courseId: z.string(),
  enrollmentId: z.string(),
  progressPercent: z.number().int(),
  completedAt: z.string().nullable(),
  completionSource: z
    .enum(["LESSONS_ONLY", "COURSE_FINAL_PASS", "ADMIN_OVERRIDE"])
    .nullable(),
  requiredLessonsCompleted: z.number().int(),
  requiredLessonsTotal: z.number().int(),
  allPublishedLessonsCompleted: z.boolean(),
  lessonAssessments: z.array(studentAssessmentProgressItemSchema),
  courseFinalAssessment: studentAssessmentProgressItemSchema.nullable(),
  blockers: z.array(z.string()),
  certificateEligible: z.boolean(),
});

export type StudentAssessmentProgressResponse = z.infer<
  typeof studentAssessmentProgressResponseSchema
>;
