import { describe, expect, it } from "vitest";

import { assessmentSubmissionUpsertBodySchema } from "@studyhouse/shared";

import { isAllowedAssessmentSubmissionMime } from "../lib/fileObjectStorage.js";

describe("assessment submission validation", () => {
  it("rejects empty submission payload", () => {
    const parsed = assessmentSubmissionUpsertBodySchema.safeParse({});
    expect(parsed.success).toBe(false);
  });

  it("accepts text answer + AI text", () => {
    const parsed = assessmentSubmissionUpsertBodySchema.safeParse({
      submissionText: "حل الطالب",
      aiEvaluationText: "نتيجة التقييم",
    });
    expect(parsed.success).toBe(true);
  });

  it("accepts file answer + AI file base64 placeholders", () => {
    const tiny = `data:application/pdf;base64,${Buffer.from("%PDF-1.4").toString("base64")}`;
    const parsed = assessmentSubmissionUpsertBodySchema.safeParse({
      submissionFileBase64: tiny,
      submissionFileName: "answer.pdf",
      aiEvaluationFileBase64: tiny,
      aiEvaluationFileName: "ai.pdf",
    });
    expect(parsed.success).toBe(true);
  });

  it("allows supported mime types only", () => {
    expect(isAllowedAssessmentSubmissionMime("application/pdf")).toBe(true);
    expect(isAllowedAssessmentSubmissionMime("image/png")).toBe(true);
    expect(isAllowedAssessmentSubmissionMime("application/zip")).toBe(false);
  });
});
