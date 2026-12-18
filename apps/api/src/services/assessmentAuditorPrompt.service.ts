import {
  ASSESSMENT_AUDITOR_PROMPT_KEY,
  DEFAULT_ASSESSMENT_AUDITOR_PROMPT,
} from "@studyhouse/shared";

import { prisma } from "../lib/prisma.js";
import { withAssessmentSchemaReady } from "./studentAssessment.service.js";

type PromptJson = { text?: unknown };

function extractPromptText(valueJson: unknown): string | null {
  if (typeof valueJson === "string" && valueJson.trim()) {
    return valueJson.trim();
  }
  if (valueJson && typeof valueJson === "object") {
    const text = (valueJson as PromptJson).text;
    if (typeof text === "string" && text.trim()) return text.trim();
  }
  return null;
}

export async function getAssessmentAuditorPromptAdmin(): Promise<{
  key: string;
  promptText: string;
  isDefault: boolean;
  updatedAt: string | null;
}> {
  return withAssessmentSchemaReady(async () => {
    const row = await prisma.appSetting.findUnique({
      where: { key: ASSESSMENT_AUDITOR_PROMPT_KEY },
    });
    const stored = extractPromptText(row?.valueJson);
    if (stored) {
      return {
        key: ASSESSMENT_AUDITOR_PROMPT_KEY,
        promptText: stored,
        isDefault: false,
        updatedAt: row?.updatedAt.toISOString() ?? null,
      };
    }
    return {
      key: ASSESSMENT_AUDITOR_PROMPT_KEY,
      promptText: DEFAULT_ASSESSMENT_AUDITOR_PROMPT,
      isDefault: true,
      updatedAt: null,
    };
  });
}

export async function updateAssessmentAuditorPromptAdmin(
  promptText: string,
): Promise<{
  key: string;
  promptText: string;
  isDefault: boolean;
  updatedAt: string;
}> {
  return withAssessmentSchemaReady(async () => {
    const text = promptText.trim();
    const row = await prisma.appSetting.upsert({
      where: { key: ASSESSMENT_AUDITOR_PROMPT_KEY },
      create: {
        key: ASSESSMENT_AUDITOR_PROMPT_KEY,
        valueJson: { text },
      },
      update: {
        valueJson: { text },
      },
    });
    return {
      key: ASSESSMENT_AUDITOR_PROMPT_KEY,
      promptText: text,
      isDefault: false,
      updatedAt: row.updatedAt.toISOString(),
    };
  });
}

/** Student-safe: prompt text only when available. */
export async function getAssessmentAuditorPromptForStudent(): Promise<{
  promptText: string | null;
  available: boolean;
}> {
  return withAssessmentSchemaReady(async () => {
    const row = await prisma.appSetting.findUnique({
      where: { key: ASSESSMENT_AUDITOR_PROMPT_KEY },
    });
    const stored = extractPromptText(row?.valueJson);
    const promptText = stored ?? DEFAULT_ASSESSMENT_AUDITOR_PROMPT;
    if (!promptText.trim()) {
      return { promptText: null, available: false };
    }
    return { promptText, available: true };
  });
}
