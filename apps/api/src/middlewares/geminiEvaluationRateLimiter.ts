import type { Request } from "express";
import rateLimit from "express-rate-limit";

/** Conservative per-user limit for paid Gemini evaluation calls. */
export const geminiEvaluationRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 8,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req: Request) => req.auth?.userId ?? req.ip ?? "anonymous",
  message: {
    success: false,
    error: {
      code: "GEMINI_RATE_LIMIT",
      message: "طلبات التقييم كثيرة. حاول بعد قليل.",
    },
  },
});
