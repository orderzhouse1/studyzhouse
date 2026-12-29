import { Prisma } from "@prisma/client";
import { ORDERZHOUSE_INBOUND_PATH } from "@studyhouse/shared";
import type { ErrorRequestHandler, NextFunction, Request, RequestHandler, Response } from "express";

import { AppError } from "../lib/AppError.js";
import { MAX_CLOCK_SKEW_SECONDS, SIGNATURE_HEADERS, signaturesMatch, signRequest } from "../lib/integrationSignature.js";
import { orderzhouseConfig } from "../lib/orderzhouseConfig.js";
import { prisma } from "../lib/prisma.js";

/** Longer than the widest window in which a captured request could still carry a valid timestamp. */
const NONCE_TTL_MS = 20 * 60_000;
export type SignedRequest = Request & { integrationKeyId?: string };

/** First gate, before the body is even read. */
export const requireIntegrationEnabled: RequestHandler = (req, _res, next) => {
  const config = orderzhouseConfig();
  if (!config) return next(new AppError("INTEGRATION_DISABLED", "Not available.", 404));
  if (config.environment !== "local" && !req.secure) return next(new AppError("HTTPS_REQUIRED", "HTTPS is required.", 403));
  next();
};

/** Authenticates OrderzHouse server requests over the exact external path and the exact raw body bytes. */
export async function requireIntegrationSignature(req: SignedRequest, _res: Response, next: NextFunction): Promise<void> {
  try {
    const config = orderzhouseConfig();
    if (!config) throw new AppError("INTEGRATION_DISABLED", "Not available.", 404);
    const keyId = req.get(SIGNATURE_HEADERS.key) ?? "";
    const timestamp = req.get(SIGNATURE_HEADERS.timestamp) ?? "";
    const nonce = req.get(SIGNATURE_HEADERS.nonce) ?? "";
    const signature = req.get(SIGNATURE_HEADERS.signature) ?? "";
    const unauthorized = () => new AppError("INVALID_SIGNATURE", "Request authentication failed.", 401);
    const path = req.originalUrl;
    // No query strings, encoded characters, empty segments or trailing slash: one spelling per resource.
    const canonicalPath = path.startsWith(`${ORDERZHOUSE_INBOUND_PATH}/`) && /^(\/[A-Za-z0-9_-]+)+$/.test(path);
    if (!canonicalPath || !/^\d{10}$/.test(timestamp) || !/^[A-Za-z0-9_-]{16,64}$/.test(nonce) || !/^v1=[0-9a-f]{64}$/.test(signature)) throw unauthorized();

    const secret = config.inboundKeys.get(keyId);
    const body: Buffer = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    const expected = signRequest(secret ?? "unknown-key", { method: req.method, path, timestamp, nonce, body });
    if (!signaturesMatch(expected, signature) || !secret) throw unauthorized();
    if (Math.abs(Date.now() / 1000 - Number(timestamp)) > MAX_CLOCK_SKEW_SECONDS) throw new AppError("STALE_REQUEST", "Request timestamp is outside the accepted window.", 401);

    try {
      await prisma.integrationNonce.create({ data: { key: `${config.environment}:${keyId}:${nonce}`, expiresAt: new Date(Date.now() + NONCE_TTL_MS) } });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") throw new AppError("REPLAYED_REQUEST", "This request was already received.", 401);
      throw e;
    }
    req.integrationKeyId = keyId;
    next();
  } catch (e) {
    next(e);
  }
}

/** After authentication only: strict UTF-8 JSON object for POST, empty body for GET. */
export const parseSignedJson: RequestHandler = (req, _res, next) => {
  const raw = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
  const invalid = (m: string) => next(new AppError("VALIDATION_ERROR", m, 400));
  if (req.method !== "POST") return raw.length ? invalid("A request body is not accepted here.") : next();
  if (!req.is("application/json")) return invalid("Content-Type must be application/json.");
  try {
    req.body = JSON.parse(new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(raw));
  } catch {
    return invalid("The body is not valid UTF-8 JSON.");
  }
  if (typeof req.body !== "object" || req.body === null || Array.isArray(req.body)) return invalid("A JSON object is required.");
  next();
};

/** Errors on the machine endpoints: exactly { code, message }, without details or internals. */
export const integrationErrorHandler: ErrorRequestHandler = (err: unknown, _req, res, _next) => {
  res.setHeader("Cache-Control", "no-store");
  const send = (status: number, code: string, message: string) => void res.status(status).json({ success: false, error: { code, message } });
  if (err instanceof AppError) return send(err.statusCode, err.code, err.message.slice(0, 500));
  const status = (err as { status?: number } | null)?.status;
  if (typeof status === "number" && status >= 400 && status < 500) return send(status, "VALIDATION_ERROR", "The request body could not be read.");
  console.error("[orderzhouse] request failed", err instanceof Error ? `${err.name}: ${err.message.slice(0, 300)}` : "unknown error");
  res.setHeader("Retry-After", "30");
  return send(503, "TEMPORARILY_UNAVAILABLE", "Temporary failure, retry later.");
};
