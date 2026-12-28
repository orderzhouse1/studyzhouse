import { Prisma } from "@prisma/client";
import type { NextFunction, Request, Response } from "express";

import { AppError } from "../lib/AppError.js";
import { MAX_CLOCK_SKEW_SECONDS, SIGNATURE_HEADERS, signaturesMatch, signRequest } from "../lib/integrationSignature.js";
import { orderzhouseConfig } from "../lib/orderzhouseConfig.js";
import { prisma } from "../lib/prisma.js";

/** Authenticates OrderzHouse server requests. `contractPrefix` + the router path is the signed path. */
export function requireIntegrationSignature(contractPrefix: string) {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    try {
      const config = orderzhouseConfig();
      // Indistinguishable from a route that does not exist while the integration is off.
      if (!config) throw new AppError("NOT_FOUND", "Not found.", 404);
      if (process.env.NODE_ENV === "production" && !req.secure) throw new AppError("HTTPS_REQUIRED", "HTTPS is required.", 403);

      const keyId = req.get(SIGNATURE_HEADERS.key) ?? "";
      const timestamp = req.get(SIGNATURE_HEADERS.timestamp) ?? "";
      const nonce = req.get(SIGNATURE_HEADERS.nonce) ?? "";
      const signature = req.get(SIGNATURE_HEADERS.signature) ?? "";
      const unauthorized = () => new AppError("INVALID_SIGNATURE", "Request authentication failed.", 401);
      if (!/^\d{10}$/.test(timestamp) || !/^[A-Za-z0-9_-]{16,64}$/.test(nonce) || Object.keys(req.query).length > 0) throw unauthorized();

      const secret = config.inboundKeys.get(keyId);
      const body = (req as Request & { rawBody?: Buffer }).rawBody ?? Buffer.alloc(0);
      const expected = signRequest(secret ?? "unknown-key", { method: req.method, path: contractPrefix + req.path, timestamp, nonce, body });
      if (!signaturesMatch(expected, signature) || !secret) throw unauthorized();
      if (Math.abs(Date.now() / 1000 - Number(timestamp)) > MAX_CLOCK_SKEW_SECONDS) throw new AppError("STALE_REQUEST", "Request timestamp is outside the accepted window.", 401);

      // The nonce outlives the timestamp window, so a captured request can never be accepted twice.
      try {
        await prisma.integrationNonce.create({ data: { key: `${keyId}:${nonce}`, expiresAt: new Date(Date.now() + 2 * MAX_CLOCK_SKEW_SECONDS * 1000 + 60_000) } });
      } catch (e) {
        if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") throw new AppError("REPLAYED_REQUEST", "This request was already received.", 401);
        throw e;
      }
      next();
    } catch (e) {
      next(e);
    }
  };
}
