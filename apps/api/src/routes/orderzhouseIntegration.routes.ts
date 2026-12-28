import {
  integrationIdempotencyKeySchema,
  integrationOpaqueIdSchema,
  ORDERZHOUSE_INBOUND_PREFIX,
  orderzhouseGrantConfirmSchema,
  orderzhouseGrantRequestSchema,
  orderzhouseGrantTokenSchema,
  orderzhouseLinkEndSchema,
} from "@studyhouse/shared";
import { Router } from "express";
import rateLimit from "express-rate-limit";

import { AppError } from "../lib/AppError.js";
import { asyncHandler } from "../middlewares/asyncHandler.js";
import { requireIntegrationSignature } from "../middlewares/requireIntegrationSignature.js";
import * as oz from "../services/orderzhouseIntegration.service.js";
import { validateBody } from "../validators/validate.js";

const limited = (max: number, key?: (id: string | undefined) => string) =>
  rateLimit({
    windowMs: 60_000,
    max,
    standardHeaders: true,
    legacyHeaders: false,
    ...(key ? { keyGenerator: (req: import("express").Request) => key(req.auth?.userId ?? req.ip) } : {}),
    message: { success: false, error: { code: "RATE_LIMITED", message: "Too many requests." } },
  });

const opaque = (v: unknown) => {
  const r = integrationOpaqueIdSchema.safeParse(v);
  if (!r.success) throw new AppError("VALIDATION_ERROR", "Invalid identifier.", 400);
  return r.data;
};

/** Mounted at {api base}/integrations/orderzhouse/v1 — server-to-server, HMAC signed, no cookies. */
export const orderzhouseServerRouter = Router();
orderzhouseServerRouter.use(limited(600), requireIntegrationSignature(ORDERZHOUSE_INBOUND_PREFIX));

orderzhouseServerRouter.post(
  "/activation-grants",
  validateBody(orderzhouseGrantRequestSchema),
  asyncHandler(async (req, res) => {
    const key = integrationIdempotencyKeySchema.safeParse(req.get("idempotency-key"));
    if (!key.success) throw new AppError("IDEMPOTENCY_KEY_REQUIRED", "A valid Idempotency-Key header is required.", 400);
    const { created, grant } = await oz.createActivationGrant(req.body, key.data);
    res.setHeader("Cache-Control", "no-store");
    res.status(created ? 201 : 200).json({ success: true, data: grant });
  }),
);

orderzhouseServerRouter.get(
  "/qualifications/:linkId/:courseId",
  asyncHandler(async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.json({ success: true, data: await oz.getQualificationSnapshot(opaque(req.params.linkId), opaque(req.params.courseId)) });
  }),
);

/** Mounted under /student (signed-in STUDENT only). */
export const orderzhouseStudentRouter = Router();
const studentLimiter = limited(20, (id) => id ?? "anonymous");
orderzhouseStudentRouter.post(
  "/orderzhouse/grants/preview",
  studentLimiter,
  validateBody(orderzhouseGrantTokenSchema),
  asyncHandler(async (req, res) => void res.json({ success: true, data: await oz.previewGrantForStudent(req.auth!.userId, req.body.token) })),
);
orderzhouseStudentRouter.post(
  "/orderzhouse/grants/confirm",
  studentLimiter,
  validateBody(orderzhouseGrantConfirmSchema),
  asyncHandler(async (req, res) => void res.json({ success: true, data: await oz.confirmGrantForStudent(req.auth!.userId, req.body.token, req) })),
);

/** Mounted under /super-admin (SUPER_ADMIN only). */
export const orderzhouseSuperAdminRouter = Router();
orderzhouseSuperAdminRouter.post(
  "/orderzhouse/links/:linkId/end",
  validateBody(orderzhouseLinkEndSchema),
  asyncHandler(async (req, res) => void res.json({ success: true, data: await oz.endLinkAdmin(opaque(req.params.linkId), req.body.reason, req.auth!.userId, req) })),
);
