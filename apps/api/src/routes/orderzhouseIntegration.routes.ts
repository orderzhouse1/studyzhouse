import {
  integrationOpaqueIdSchema,
  integrationUuidSchema,
  orderzhouseConfirmRequestSchema,
  orderzhouseGrantConsentSchema,
  orderzhouseGrantRequestSchema,
  orderzhouseGrantTokenSchema,
  orderzhouseLinkEndSchema,
  orderzhouseRevokeRequestSchema,
  qualificationPolicyApproveSchema,
} from "@studyhouse/shared";
import express, { Router, type Request, type RequestHandler } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";

import { AppError } from "../lib/AppError.js";
import { asyncHandler } from "../middlewares/asyncHandler.js";
import { integrationErrorHandler, parseSignedJson, requireIntegrationEnabled, requireIntegrationSignature, type SignedRequest } from "../middlewares/requireIntegrationSignature.js";
import * as oz from "../services/orderzhouseIntegration.service.js";
import { approvePolicyVersion, getPolicyVersionState } from "../services/qualification.service.js";
import { validateBody } from "../validators/validate.js";

const limited = (max: number, key: (req: Request) => string) =>
  rateLimit({
    windowMs: 60_000,
    max,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: key,
    message: { success: false, error: { code: "RATE_LIMITED", message: "Too many requests." } },
  });
const byKey = (req: Request) => (req as SignedRequest).integrationKeyId ?? "none";
const ipOf = (req: Request) => req.ip ?? "unknown";

const param = <T,>(schema: z.ZodType<T>, v: unknown): T => {
  const r = schema.safeParse(v);
  if (!r.success) throw new AppError("VALIDATION_ERROR", "Invalid identifier.", 400);
  return r.data;
};

/** Strict body check, then the Idempotency-Key and path ids must repeat what the signed body says. */
const command = <T extends { linkId: string }>(schema: z.ZodType<T>, idOf: (b: T) => string): RequestHandler => (req, _res, next) => {
  if ((req.body as { schemaVersion?: unknown }).schemaVersion !== undefined && (req.body as { schemaVersion?: unknown }).schemaVersion !== 1) {
    return next(new AppError("UNSUPPORTED_SCHEMA_VERSION", "Only schemaVersion 1 is supported.", 422));
  }
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return next(new AppError("VALIDATION_ERROR", "The request does not match the contract.", 400));
  const key = req.get("idempotency-key");
  if (!key) return next(new AppError("IDEMPOTENCY_KEY_REQUIRED", "An Idempotency-Key header is required.", 400));
  if (key !== idOf(parsed.data)) return next(new AppError("VALIDATION_ERROR", "Idempotency-Key does not match the request.", 400));
  if (req.params.linkId !== undefined && req.params.linkId !== parsed.data.linkId) return next(new AppError("VALIDATION_ERROR", "The path does not match the request.", 400));
  req.body = parsed.data;
  next();
};

/** Mounted at /api/v1/integrations/orderzhouse/v1: server-to-server, HMAC signed, no cookies, no browser access. */
export const orderzhouseServerRouter = Router({ caseSensitive: true, strict: true });
orderzhouseServerRouter.use(
  limited(1200, ipOf),
  requireIntegrationEnabled,
  express.raw({ type: () => true, limit: "16kb", inflate: false }),
  requireIntegrationSignature,
  limited(600, byKey),
  parseSignedJson,
  (_req, res, next) => {
    res.setHeader("Cache-Control", "no-store");
    next();
  },
);

orderzhouseServerRouter.post(
  "/activation-grants",
  command(orderzhouseGrantRequestSchema, (b) => b.grantId),
  asyncHandler(async (req, res) => {
    const { created, grant } = await oz.createActivationGrant(req.body);
    res.status(created ? 201 : 200).json({ success: true, data: grant });
  }),
);
orderzhouseServerRouter.get(
  "/links/:linkId",
  asyncHandler(async (req, res) => void res.json({ success: true, data: await oz.getLinkState(param(integrationUuidSchema, req.params.linkId)) })),
);
orderzhouseServerRouter.post(
  "/links/:linkId/confirm",
  limited(20, (req) => `${byKey(req)}:${String(req.params.linkId)}`),
  limited(120, byKey),
  command(orderzhouseConfirmRequestSchema, (b) => b.operationId),
  asyncHandler(async (req, res) => void res.json({ success: true, data: await oz.confirmLink(req.body) })),
);
orderzhouseServerRouter.post(
  "/links/:linkId/revoke",
  command(orderzhouseRevokeRequestSchema, (b) => b.operationId),
  asyncHandler(async (req, res) => void res.json({ success: true, data: await oz.revokeLinkByPartner(req.body) })),
);
orderzhouseServerRouter.get(
  "/qualifications/:linkId/:courseId",
  asyncHandler(async (req, res) => {
    const linkId = param(integrationUuidSchema, req.params.linkId);
    res.json({ success: true, data: await oz.getQualificationSnapshot(linkId, param(integrationOpaqueIdSchema, req.params.courseId)) });
  }),
);
orderzhouseServerRouter.use((_req, _res, next) => next(new AppError("NOT_FOUND", "Unknown endpoint.", 404)));
orderzhouseServerRouter.use(integrationErrorHandler);

/** Mounted under /student (signed-in STUDENT only). */
export const orderzhouseStudentRouter = Router();
const studentKey = (req: Request) => req.auth?.userId ?? ipOf(req);
const noStore: RequestHandler = (_req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  next();
};
orderzhouseStudentRouter.post(
  "/orderzhouse/grants/preview",
  limited(20, studentKey),
  noStore,
  validateBody(orderzhouseGrantTokenSchema),
  asyncHandler(async (req, res) => void res.json({ success: true, data: await oz.previewGrantForStudent(req.auth!.userId, req.body.token) })),
);
orderzhouseStudentRouter.post(
  "/orderzhouse/grants/consent",
  limited(5, studentKey),
  limited(30, ipOf),
  noStore,
  validateBody(orderzhouseGrantConsentSchema),
  asyncHandler(async (req, res) => void res.json({ success: true, data: await oz.consentForStudent(req.auth!.userId, req.body.token, req) })),
);
orderzhouseStudentRouter.get(
  "/orderzhouse/link",
  limited(60, studentKey),
  noStore,
  asyncHandler(async (req, res) => void res.json({ success: true, data: await oz.getStudentLinkStatus(req.auth!.userId) })),
);

/** Mounted under /super-admin (SUPER_ADMIN only). */
export const orderzhouseSuperAdminRouter = Router();
orderzhouseSuperAdminRouter.get(
  "/orderzhouse/links",
  asyncHandler(async (req, res) => void res.json({ success: true, data: await oz.supportOverview(param(z.string().trim().max(200).optional(), req.query.q) || null) })),
);
orderzhouseSuperAdminRouter.post(
  "/orderzhouse/links/:linkId/end",
  validateBody(orderzhouseLinkEndSchema),
  asyncHandler(async (req, res) => void res.json({ success: true, data: await oz.endLinkAdmin(param(integrationUuidSchema, req.params.linkId), req.body.reasonCode, req.body.note, req.auth!.userId, req) })),
);
orderzhouseSuperAdminRouter.get(
  "/courses/:courseId/qualification-policy/version",
  asyncHandler(async (req, res) => void res.json({ success: true, data: await getPolicyVersionState(param(integrationOpaqueIdSchema, req.params.courseId)) })),
);
orderzhouseSuperAdminRouter.post(
  "/courses/:courseId/qualification-policy/approve",
  validateBody(qualificationPolicyApproveSchema),
  asyncHandler(async (req, res) => void res.json({ success: true, data: await approvePolicyVersion(param(integrationOpaqueIdSchema, req.params.courseId), req.body.note, req.auth!.userId, req) })),
);
