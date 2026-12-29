import { z } from "zod";

/* ───────────── Telemetry ───────────── */

export const PLAYBACK_EVENT_TYPES = [
  "LESSON_OPENED",
  "VIDEO_START",
  "VIDEO_PAUSE",
  "VIDEO_RESUME",
  "VIDEO_SEEK",
  "VIDEO_RATE_CHANGE",
  "VIDEO_BUFFERING",
  "VIDEO_ENDED",
  "VIDEO_HEARTBEAT",
  "VISIBILITY_CHANGE",
  "LESSON_EXIT",
] as const;
export type PlaybackEventType = (typeof PLAYBACK_EVENT_TYPES)[number];

const idStr = z.string().min(6).max(64).regex(/^[A-Za-z0-9_-]+$/);
const pos = z.number().finite().min(0).max(86_400);

export const telemetryEventSchema = z.object({
  eventId: idStr,
  seq: z.number().int().min(0).max(1_000_000),
  type: z.enum(PLAYBACK_EVENT_TYPES),
  position: pos.optional(),
  prevPosition: pos.optional(),
  rate: z.number().min(0.25).max(4).optional(),
  visibility: z.enum(["visible", "hidden"]).optional(),
  clientTs: z.number().int().positive(),
});

export const telemetrySegmentSchema = z.object({
  segmentId: idStr,
  start: pos,
  end: pos,
  rate: z.number().min(0.25).max(4),
  wallClockSeconds: z.number().min(0).max(86_400),
  hidden: z.boolean().default(false),
});

export const telemetryBatchSchema = z.object({
  lessonId: z.string().min(1).max(64),
  sessionId: idStr,
  videoId: z.string().min(1).max(32),
  /** Duration reported by the player; validated against the trusted lesson duration. */
  playerDuration: z.number().min(0).max(86_400).optional(),
  events: z.array(telemetryEventSchema).max(100).default([]),
  segments: z.array(telemetrySegmentSchema).max(100).default([]),
});
export type TelemetryBatch = z.infer<typeof telemetryBatchSchema>;

/* ───────────── Practical assignments ───────────── */

export const PRACTICAL_SUBMISSION_FORMATS = ["pdf", "docx", "txt"] as const;

export const rubricCriterionInputSchema = z.object({
  key: z
    .string()
    .min(1)
    .max(40)
    .regex(/^[a-z0-9_]+$/, "معرّف المعيار: أحرف إنجليزية صغيرة وأرقام و _ فقط"),
  title: z.string().min(2).max(120),
  description: z.string().max(2000).default(""),
  satisfactory: z.string().max(2000).default(""),
  maxPoints: z.number().int().min(1).max(100),
});
export type RubricCriterionInput = z.infer<typeof rubricCriterionInputSchema>;

export const practicalAssignmentUpsertSchema = z.object({
  lessonId: z.string().min(1).max(64),
  title: z.string().min(3).max(200),
  instructions: z.string().max(20_000).default(""),
  isRequired: z.boolean().default(true),
  aiEnabled: z.boolean().default(true),
  passThreshold: z.number().int().min(0).max(99).default(80),
  allowedFormats: z.array(z.enum(PRACTICAL_SUBMISSION_FORMATS)).min(1).default(["pdf", "docx", "txt"]),
  maxFileBytes: z.number().int().min(10_000).max(20 * 1024 * 1024).default(10 * 1024 * 1024),
  maxAttempts: z.number().int().min(1).max(50).nullable().default(null),
  allowTextResponse: z.boolean().default(false),
  qualificationRelevant: z.boolean().default(true),
  modelAnswerText: z.string().max(60_000).nullable().optional(),
  evaluatorNotes: z.string().max(10_000).nullable().optional(),
  sortOrder: z.number().int().min(0).max(1000).default(0),
});
export type PracticalAssignmentUpsert = z.infer<typeof practicalAssignmentUpsertSchema>;

export const rubricReplaceSchema = z.object({
  criteria: z.array(rubricCriterionInputSchema).min(1).max(15),
});

export const practicalFileUploadSchema = z.object({
  fileName: z.string().min(1).max(200),
  /** data: URL (base64), matching the project's existing upload convention. */
  dataUrl: z.string().min(10).max(28 * 1024 * 1024),
});

export const practicalSubmissionCreateSchema = z.object({
  fileName: z.string().min(1).max(200).optional(),
  dataUrl: z.string().max(28 * 1024 * 1024).optional(),
  textResponse: z.string().max(60_000).optional(),
});

export const practicalReviewSchema = z.object({
  newScore: z.number().int().min(0).max(100),
  reason: z.string().min(5).max(4000),
});

export const practicalPreviewSchema = z.object({
  sampleText: z.string().min(20).max(60_000),
});

/* ───────────── AI evaluation structured result ───────────── */

export const aiCriterionResultSchema = z.object({
  criterion_id: z.string(),
  earned_points: z.number(),
  feedback: z.string(),
  lost_points_reason: z.string(),
  evidence: z.array(z.string()),
});

export const aiEvaluationResultSchema = z.object({
  evaluation_status: z.enum(["evaluated", "unreadable_or_empty", "off_topic", "needs_manual_review"]),
  criteria: z.array(aiCriterionResultSchema),
  strengths: z.array(z.string()),
  issues: z.array(z.string()),
  missing_requirements: z.array(z.string()),
  improvement_suggestions: z.array(z.string()),
  overall_feedback: z.string(),
  uncertainty: z.enum(["low", "medium", "high"]),
});
export type AiEvaluationResult = z.infer<typeof aiEvaluationResultSchema>;

/** Owner rule: strictly greater than threshold passes (default 80 → 81 passes, 80 fails). */
export function isPracticalPass(score: number, passThreshold: number): boolean {
  return score > passThreshold;
}

export const QUALIFICATION_STATUSES = [
  "NOT_CONFIGURED",
  "NOT_STARTED",
  "IN_PROGRESS",
  "REVISION_REQUIRED",
  "QUALIFIED",
  "MANUAL_REVIEW_REQUIRED",
  "REVOKED",
] as const;
export type QualificationStatus = (typeof QUALIFICATION_STATUSES)[number];

export const qualificationPolicySchema = z.object({
  enabled: z.boolean(),
  requireAllRequiredTasks: z.boolean().default(true),
  requireLessonQuizzesPassed: z.boolean().default(false),
  requireFinalAssessment: z.boolean().default(false),
  /** Omitted by older clients: the stored value is then kept unchanged. */
  requireAllRequiredLessons: z.boolean().optional(),
  /** Strict automatic track: implies lessons, tasks and an auto-graded final, with real AI evidence only. */
  professionalTrack: z.boolean().optional(),
  /** Share of a video lesson that must have been observed playing (professional track). */
  minLessonCoveragePercent: z.number().int().min(50).max(100).optional(),
  /** Hours before a used-up block of attempts reopens (professional track). */
  retryCooldownHours: z.number().int().min(1).max(720).optional(),
  minAverageScore: z.number().int().min(0).max(100).nullable().default(null),
  notes: z.string().max(4000).nullable().optional(),
});

export const qualificationDecisionSchema = z.object({
  status: z.enum(["QUALIFIED", "MANUAL_REVIEW_REQUIRED", "REVISION_REQUIRED"]),
  reason: z.string().min(5).max(4000),
});
