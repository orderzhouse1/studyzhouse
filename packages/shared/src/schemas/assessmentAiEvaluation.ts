import { z } from "zod";

/** AppSetting key for global Gemini assessment feature + budget controls. */
export const GEMINI_ASSESSMENT_SETTINGS_KEY = "gemini_assessment_settings";

export const DEFAULT_GEMINI_MODEL = "gemini-3.8-flash";

/** Allowed model ids (validated server-side; override via GEMINI_MODEL). */
export const GEMINI_ALLOWED_MODELS = [
  "gemini-3.8-flash",
  "gemini-3.5-flash-lite",
  "gemini-2.5-flash",
  "gemini-2.5-flash-lite",
] as const;

export type GeminiAllowedModel = (typeof GEMINI_ALLOWED_MODELS)[number];

export const geminiRubricBreakdownItemSchema = z.object({
  criterion: z.string().min(1).max(200),
  score: z.number().finite().nullable().optional(),
  maxScore: z.number().positive().finite().nullable().optional(),
  comment: z.string().max(2000).nullable().optional(),
});

export const geminiStructuredResultSchema = z.object({
  score: z.number().min(0).max(1000).finite(),
  maxScore: z.number().positive().max(1000).finite().default(100),
  summary: z.string().min(1).max(4000),
  strengths: z.array(z.string().min(1).max(500)).max(12).default([]),
  improvements: z.array(z.string().min(1).max(500)).max(12).default([]),
  rubricBreakdown: z.array(geminiRubricBreakdownItemSchema).max(20).default([]),
  confidence: z.enum(["low", "medium", "high"]).default("medium"),
  warnings: z.array(z.string().min(1).max(500)).max(12).default([]),
  readiness: z
    .enum([
      "ready_to_submit",
      "minor_revisions",
      "major_revisions",
      "not_ready",
      "insufficient_evidence",
    ])
    .default("minor_revisions"),
});

export type GeminiStructuredResult = z.infer<typeof geminiStructuredResultSchema>;

export const assessmentAiEvaluateBodySchema = z
  .object({
    answerText: z.string().max(50_000).optional(),
    /** data:mime;base64,... for student answer file (PDF/images/text). */
    answerFileBase64: z.string().max(12_000_000).optional(),
    answerFileName: z.string().max(255).optional(),
    /** Prevents duplicate charges on double-click / retry. */
    idempotencyKey: z.string().min(8).max(128),
    /** Optional limited follow-up; must not change canonical score silently. */
    followUpQuestion: z.string().max(1000).optional(),
  })
  .superRefine((val, ctx) => {
    const hasText = Boolean(val.answerText?.trim());
    const hasFile = Boolean(val.answerFileBase64?.trim());
    if (!hasText && !hasFile) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "أضف إجابة نصية أو ملفًا للتقييم.",
        path: ["answerText"],
      });
    }
  });

export type AssessmentAiEvaluateBody = z.infer<
  typeof assessmentAiEvaluateBodySchema
>;

export const assessmentAiSubmitWithEvaluationBodySchema = z.object({
  evaluationId: z.string().min(1),
  answerText: z.string().max(50_000).optional(),
  answerFileBase64: z.string().max(12_000_000).optional(),
  answerFileName: z.string().max(255).optional(),
});

export type AssessmentAiSubmitWithEvaluationBody = z.infer<
  typeof assessmentAiSubmitWithEvaluationBodySchema
>;

export const geminiAssessmentSettingsSchema = z.object({
  enabled: z.boolean().default(false),
  emergencyDisabled: z.boolean().default(false),
  defaultMaxEvaluationsPerStudent: z.number().int().min(1).max(20).default(2),
  dailyBudgetUsd: z.number().positive().max(10_000).nullable().default(null),
  monthlyBudgetUsd: z.number().positive().max(100_000).nullable().default(null),
  inputPricePer1MTokensUsd: z.number().nonnegative().default(0.15),
  outputPricePer1MTokensUsd: z.number().nonnegative().default(0.6),
  disclosureAcceptedRequired: z.boolean().default(true),
});

export type GeminiAssessmentSettings = z.infer<
  typeof geminiAssessmentSettingsSchema
>;

export const DEFAULT_GEMINI_ASSESSMENT_SETTINGS: GeminiAssessmentSettings =
  geminiAssessmentSettingsSchema.parse({});
