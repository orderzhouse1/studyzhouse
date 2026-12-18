import type { NextFunction, Request, Response } from "express";

import { AppError } from "../lib/AppError.js";

export function errorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction,
): void {
  if (err instanceof AppError) {
    res.status(err.statusCode).json({
      success: false,
      error: {
        code: err.code,
        message: err.message,
        details: err.details,
      },
    });
    return;
  }

  // body-parser errors carry an HTTP status and a `type`; they are client errors, not 500s.
  const bp = err as { type?: string; status?: number } | null;
  if (bp && bp.type === "entity.too.large") {
    res.status(413).json({ success: false, error: { code: "PAYLOAD_TOO_LARGE", message: "حجم الطلب أكبر من المسموح." } });
    return;
  }
  if (bp && bp.type === "entity.parse.failed") {
    res.status(400).json({ success: false, error: { code: "INVALID_JSON", message: "صيغة الطلب غير صالحة." } });
    return;
  }

  console.error("[api] unhandled error", err);

  const message =
    err instanceof Error ? err.message : "حدث خطأ غير متوقع على الخادم.";

  // Avoid leaking internals in production
  const safeMessage =
    process.env.NODE_ENV === "production"
      ? "حدث خطأ غير متوقع على الخادم."
      : message;

  res.status(500).json({
    success: false,
    error: {
      code: "INTERNAL_ERROR",
      message: safeMessage,
    },
  });
}
