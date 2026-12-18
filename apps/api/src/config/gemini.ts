import {
  DEFAULT_GEMINI_MODEL,
  GEMINI_ALLOWED_MODELS,
  type GeminiAllowedModel,
} from "@studyhouse/shared";

import { AppError } from "../lib/AppError.js";

export type GeminiRuntimeConfig = {
  apiKey: string | null;
  model: GeminiAllowedModel;
  /** Process env hard switch — OFF by default. */
  envEnabled: boolean;
  timeoutMs: number;
  maxAttachmentBytes: number;
  maxOutputTokens: number;
};

function parseBool(raw: string | undefined, fallback: boolean): boolean {
  if (raw === undefined || raw === "") return fallback;
  const v = raw.trim().toLowerCase();
  if (["1", "true", "yes", "on"].includes(v)) return true;
  if (["0", "false", "no", "off"].includes(v)) return false;
  return fallback;
}

export function resolveGeminiModel(
  raw: string | undefined,
): GeminiAllowedModel {
  const candidate = (raw?.trim() || DEFAULT_GEMINI_MODEL) as string;
  if ((GEMINI_ALLOWED_MODELS as readonly string[]).includes(candidate)) {
    return candidate as GeminiAllowedModel;
  }
  throw new AppError(
    "GEMINI_MODEL_INVALID",
    `نموذج Gemini غير مدعوم: ${candidate}`,
    500,
  );
}

/**
 * Reads Gemini settings from process.env (never from client).
 * Prefer GEMINI_API_KEY. StudyzHouse passes that key explicitly to the SDK,
 * so a present GOOGLE_API_KEY must not silently replace it.
 */
export function loadGeminiRuntimeConfig(): GeminiRuntimeConfig {
  const apiKey = process.env.GEMINI_API_KEY?.trim() || null;
  return {
    apiKey,
    model: resolveGeminiModel(process.env.GEMINI_MODEL),
    envEnabled: parseBool(process.env.GEMINI_ASSESSMENT_ENABLED, false),
    timeoutMs: Math.min(
      Math.max(Number(process.env.GEMINI_TIMEOUT_MS ?? 90_000) || 90_000, 10_000),
      180_000,
    ),
    maxAttachmentBytes: Math.min(
      Math.max(
        Number(process.env.GEMINI_MAX_ATTACHMENT_BYTES ?? 8 * 1024 * 1024) ||
          8 * 1024 * 1024,
        256 * 1024,
      ),
      15 * 1024 * 1024,
    ),
    maxOutputTokens: Math.min(
      Math.max(Number(process.env.GEMINI_MAX_OUTPUT_TOKENS ?? 4096) || 4096, 512),
      8192,
    ),
  };
}

export function assertGeminiConfigured(cfg: GeminiRuntimeConfig): void {
  if (!cfg.envEnabled) {
    throw new AppError(
      "GEMINI_DISABLED",
      "تقييم Gemini غير مفعّل حالياً.",
      503,
    );
  }
  if (!cfg.apiKey) {
    throw new AppError(
      "GEMINI_NOT_CONFIGURED",
      "مفتاح Gemini غير مُعدّ على الخادم.",
      503,
    );
  }
}
