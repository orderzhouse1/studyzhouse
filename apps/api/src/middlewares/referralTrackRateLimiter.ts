import type { Request, Response } from "express";
import rateLimit from "express-rate-limit";

/** Abuse guard for public referral attribution tracking. */
export const referralTrackRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator(req: Request): string {
    const auth = req.auth;
    if (auth?.userId) return `referral-track:user:${auth.userId}`;
    const xf = req.headers["x-forwarded-for"];
    const ip =
      typeof xf === "string" && xf.length > 0
        ? xf.split(",")[0]?.trim()
        : req.ip;
    return `referral-track:ip:${ip ?? "unknown"}`;
  },
  handler(_req: Request, res: Response): void {
    res.status(429).json({
      success: false,
      error: {
        code: "RATE_LIMIT",
        message: "محاولات تتبّع الإحالة كثيرة. انتظر قليلاً ثم أعد المحاولة.",
      },
    });
  },
});
