import { z } from "zod";

/**
 * StudyzHouse <-> OrderzHouse shared contract V1 (revision 2026-12-29 / U1).
 * Normative source: docs/integrations/orderzhouse-v1/contract. These schemas mirror contract/schemas and are
 * tested against the frozen fixtures. Do not change a field, enum or path here without a new contract revision.
 */
export const ORDERZHOUSE_CONTRACT_SCHEMA_VERSION = 1 as const;
/** Exact external paths: these are the signed strings. */
export const ORDERZHOUSE_INBOUND_PATH = "/api/v1/integrations/orderzhouse/v1";
export const ORDERZHOUSE_EVENTS_PATH = "/api/integrations/studyzhouse/v1/qualification-events";

export const integrationUuidSchema = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
export const integrationOpaqueIdSchema = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);
const uuid = integrationUuidSchema;
const opaque = integrationOpaqueIdSchema;
const positive = z.number().int().min(1).max(Number.MAX_SAFE_INTEGER);
const count = z.number().int().min(0).max(10_000);
const version = z.literal(ORDERZHOUSE_CONTRACT_SCHEMA_VERSION);
const httpsUrl = z.string().url().regex(/^https:\/\//);
export const integrationTimestampSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/)
  .refine((s) => {
    const t = new Date(s);
    // Rejects dates that JavaScript would silently roll over (e.g. 30 February).
    return !Number.isNaN(t.getTime()) && t.toISOString().slice(0, 19) === s.slice(0, 19);
  });

const reference = { schemaVersion: version, linkId: uuid, orderzSubjectId: uuid, courseId: opaque, policyVersion: positive };

export const orderzhouseGrantRequestSchema = z
  .object({ ...reference, grantId: uuid, issuedAt: integrationTimestampSchema, expiresAt: integrationTimestampSchema })
  .strict();
export type OrderzhouseGrantRequest = z.infer<typeof orderzhouseGrantRequestSchema>;

export const ORDERZHOUSE_LINK_STATUSES = ["PENDING", "AWAITING_OH_CONFIRMATION", "ACTIVE", "ENDED"] as const;
export type OrderzhouseLinkStatus = (typeof ORDERZHOUSE_LINK_STATUSES)[number];
export const ORDERZHOUSE_GRANT_STATUSES = ["ISSUED", "AWAITING_CONFIRMATION", "CONSUMED", "EXPIRED", "SUPERSEDED", "REVOKED"] as const;
export type OrderzhouseGrantStatus = (typeof ORDERZHOUSE_GRANT_STATUSES)[number];

export const orderzhouseGrantResponseSchema = z
  .object({
    ...reference,
    grantId: uuid,
    linkStatus: z.enum(ORDERZHOUSE_LINK_STATUSES),
    grantStatus: z.enum(ORDERZHOUSE_GRANT_STATUSES),
    activationUrl: httpsUrl.nullable(),
    expiresAt: integrationTimestampSchema,
    activationExpiresAt: integrationTimestampSchema.nullable(),
  })
  .strict()
  .refine((g) => (g.grantStatus === "ISSUED") === (g.activationUrl !== null) && (g.activationUrl === null) === (g.activationExpiresAt === null));
export type OrderzhouseGrantResponse = z.infer<typeof orderzhouseGrantResponseSchema>;

export const orderzhouseConfirmRequestSchema = z
  .object({ ...reference, operationId: uuid, grantId: uuid, candidateId: uuid, studentId: opaque, confirmationCode: z.string().regex(/^[A-Z0-9]{10}$/) })
  .strict();
export type OrderzhouseConfirmRequest = z.infer<typeof orderzhouseConfirmRequestSchema>;

export const ORDERZHOUSE_REVOKE_REASONS = ["USER_REQUEST", "WRONG_ACCOUNT", "SECURITY", "ACCOUNT_CLOSED", "OTHER_AUTHORIZED"] as const;
export const orderzhouseRevokeRequestSchema = z
  .object({ schemaVersion: version, operationId: uuid, linkId: uuid, orderzSubjectId: uuid, reasonCode: z.enum(ORDERZHOUSE_REVOKE_REASONS) })
  .strict();
export type OrderzhouseRevokeRequest = z.infer<typeof orderzhouseRevokeRequestSchema>;

export const orderzhouseLinkStateSchema = z
  .object({
    ...reference,
    grantId: uuid,
    linkStatus: z.enum(ORDERZHOUSE_LINK_STATUSES),
    studentId: opaque.nullable(),
    enrollmentId: opaque.nullable(),
    candidateId: uuid.nullable(),
    confirmationExpiresAt: integrationTimestampSchema.nullable(),
    confirmationOperationId: uuid.nullable(),
    continueUrl: httpsUrl.nullable(),
  })
  .strict()
  .superRefine((l, ctx) => {
    const bad = (path: string) => ctx.addIssue({ code: z.ZodIssueCode.custom, path: [path], message: `inconsistent with ${l.linkStatus}` });
    const awaiting = l.linkStatus === "AWAITING_OH_CONFIRMATION";
    const active = l.linkStatus === "ACTIVE";
    if (awaiting !== (l.candidateId !== null)) bad("candidateId");
    if (awaiting !== (l.confirmationExpiresAt !== null)) bad("confirmationExpiresAt");
    if (active !== (l.continueUrl !== null)) bad("continueUrl");
    if (l.linkStatus === "PENDING" && l.studentId) bad("studentId");
    if ((awaiting || active) && !l.studentId) bad("studentId");
    if (l.linkStatus !== "ENDED" && active !== (l.enrollmentId !== null)) bad("enrollmentId");
    if (l.linkStatus !== "ENDED" && active !== (l.confirmationOperationId !== null)) bad("confirmationOperationId");
  });
export type OrderzhouseLinkState = z.infer<typeof orderzhouseLinkStateSchema>;

/** Body of GET qualifications and of every qualification event: exactly 19 fields. */
export const orderzhouseQualificationSnapshotSchema = z
  .object({
    ...reference,
    eventId: uuid,
    revision: positive,
    studentId: opaque,
    enrollmentId: opaque.nullable(),
    enrollmentStatus: z.enum(["NONE", "ACTIVE", "COMPLETED", "REVOKED"]),
    requiredLessons: count,
    completedRequiredLessons: count,
    requiredTasks: count,
    passedRequiredTasks: count,
    finalAssessmentStatus: z.enum(["NOT_CONFIGURED", "LOCKED", "AVAILABLE", "IN_PROGRESS", "FAILED", "ATTEMPTS_EXHAUSTED", "PASSED"]),
    qualificationStatus: z.enum(["NOT_CONFIGURED", "NOT_STARTED", "IN_PROGRESS", "REVISION_REQUIRED", "QUALIFIED", "REVOKED"]),
    /** Mock, human and self-reported evidence have no representation on the wire. */
    evidenceType: z.enum(["NONE", "REAL_AUTOMATIC"]),
    qualifiedAt: integrationTimestampSchema.nullable(),
    updatedAt: integrationTimestampSchema,
  })
  .strict()
  .superRefine((s, ctx) => {
    const bad = (path: string) => ctx.addIssue({ code: z.ZodIssueCode.custom, path: [path], message: "inconsistent snapshot" });
    if ((s.enrollmentStatus === "NONE") !== (s.enrollmentId === null)) bad("enrollmentId");
    if (s.completedRequiredLessons > s.requiredLessons) bad("completedRequiredLessons");
    if (s.passedRequiredTasks > s.requiredTasks) bad("passedRequiredTasks");
    if (s.enrollmentStatus === "REVOKED" && s.qualificationStatus !== "REVOKED") bad("qualificationStatus");
    if ((s.qualificationStatus === "QUALIFIED") !== (s.qualifiedAt !== null)) bad("qualifiedAt");
    if (s.qualificationStatus === "QUALIFIED") {
      if (s.enrollmentStatus !== "ACTIVE" && s.enrollmentStatus !== "COMPLETED") bad("enrollmentStatus");
      if (s.requiredLessons < 1 || s.completedRequiredLessons !== s.requiredLessons) bad("completedRequiredLessons");
      if (s.requiredTasks < 1 || s.passedRequiredTasks !== s.requiredTasks) bad("passedRequiredTasks");
      if (s.finalAssessmentStatus !== "PASSED") bad("finalAssessmentStatus");
      if (s.evidenceType !== "REAL_AUTOMATIC") bad("evidenceType");
      if (s.qualifiedAt && new Date(s.qualifiedAt) > new Date(s.updatedAt)) bad("qualifiedAt");
    }
  });
export type OrderzhouseQualificationSnapshot = z.infer<typeof orderzhouseQualificationSnapshotSchema>;

export const orderzhouseEventAckSchema = z
  .object({ success: z.literal(true), data: z.object({ outcome: z.enum(["APPLIED", "DUPLICATE", "STALE", "UNCHANGED"]), eventId: uuid, revision: positive }).strict() })
  .strict();
export const orderzhouseErrorSchema = z
  .object({ success: z.literal(false), error: z.object({ code: z.string().regex(/^[A-Z][A-Z0-9_]{1,63}$/), message: z.string().max(500) }).strict() })
  .strict();

/* ── StudyzHouse-internal (signed-in student / super admin); not part of the wire contract ── */
const token = z.string().trim().regex(/^OZG-[0-9A-F]{64}$/);
export const orderzhouseGrantTokenSchema = z.object({ token }).strict();
export const orderzhouseGrantConsentSchema = z.object({ token, consent: z.literal(true) }).strict();
export const orderzhouseLinkEndSchema = z.object({ reasonCode: z.enum(ORDERZHOUSE_REVOKE_REASONS), note: z.string().trim().min(5).max(500) }).strict();
export const qualificationPolicyApproveSchema = z.object({ note: z.string().trim().min(5).max(500) }).strict();
