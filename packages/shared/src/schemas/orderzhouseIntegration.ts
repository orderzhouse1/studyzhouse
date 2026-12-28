import { z } from "zod";

/** StudyzHouse <-> OrderzHouse integration contract V1. Single source of field names and meanings on this side. */
export const ORDERZHOUSE_CONTRACT_SCHEMA_VERSION = 1 as const;
export const ORDERZHOUSE_INBOUND_PREFIX = "/integrations/orderzhouse/v1";
export const ORDERZHOUSE_EVENTS_PATH = "/integrations/studyzhouse/v1/qualification-events";

/** Opaque identifiers only: an email address, phone number or name can never pass this pattern. */
export const integrationOpaqueIdSchema = z.string().regex(/^[A-Za-z0-9_-]{8,128}$/, "opaque identifier expected");
export const integrationIdempotencyKeySchema = z.string().regex(/^[A-Za-z0-9_-]{16,128}$/);

export const orderzhouseGrantRequestSchema = z
  .object({
    linkId: integrationOpaqueIdSchema,
    orderzSubjectId: integrationOpaqueIdSchema,
    courseId: integrationOpaqueIdSchema,
    /** Optional masked label of the OrderzHouse account, shown to the student before they confirm. */
    subjectLabel: z.string().trim().min(1).max(60).regex(/^[^<>\r\n]*$/).optional(),
  })
  .strict();
export type OrderzhouseGrantRequest = z.infer<typeof orderzhouseGrantRequestSchema>;

export const orderzhouseGrantResponseSchema = z
  .object({
    schemaVersion: z.literal(1),
    grantId: z.string(),
    linkId: z.string(),
    orderzSubjectId: z.string(),
    courseId: z.string(),
    linkStatus: z.enum(["PENDING", "ACTIVE", "ENDED"]),
    grantStatus: z.enum(["ISSUED", "CONSUMED", "EXPIRED"]),
    activationUrl: z.string().url().nullable(),
    expiresAt: z.string().datetime(),
  })
  .strict();
export type OrderzhouseGrantResponse = z.infer<typeof orderzhouseGrantResponseSchema>;

/** Body of GET qualifications and of every qualification event. */
export const orderzhouseQualificationSnapshotSchema = z
  .object({
    eventId: z.string().uuid(),
    schemaVersion: z.literal(1),
    revision: z.number().int().min(1),
    linkId: z.string(),
    orderzSubjectId: z.string(),
    studentId: z.string(),
    courseId: z.string(),
    enrollmentId: z.string().nullable(),
    enrollmentStatus: z.enum(["NONE", "ACTIVE", "COMPLETED", "REVOKED"]),
    policyVersion: z.number().int().min(1).nullable(),
    requiredLessons: z.number().int().min(0),
    completedRequiredLessons: z.number().int().min(0),
    requiredTasks: z.number().int().min(0),
    passedRequiredTasks: z.number().int().min(0),
    finalAssessmentStatus: z.enum(["NOT_CONFIGURED", "LOCKED", "AVAILABLE", "IN_PROGRESS", "FAILED", "ATTEMPTS_EXHAUSTED", "PASSED"]),
    qualificationStatus: z.enum(["NOT_CONFIGURED", "NOT_STARTED", "IN_PROGRESS", "REVISION_REQUIRED", "QUALIFIED", "REVOKED"]),
    evidenceType: z.enum(["REAL_AUTOMATIC", "MOCK", "NONE"]),
    qualifiedAt: z.string().datetime().nullable(),
    updatedAt: z.string().datetime(),
  })
  .strict();
export type OrderzhouseQualificationSnapshot = z.infer<typeof orderzhouseQualificationSnapshotSchema>;

export const orderzhouseGrantTokenSchema = z.object({ token: z.string().trim().regex(/^OZG-[0-9A-Fa-f]{64}$/) }).strict();
export const orderzhouseGrantConfirmSchema = z.object({ token: z.string().trim().regex(/^OZG-[0-9A-Fa-f]{64}$/), confirm: z.literal(true) }).strict();
export const orderzhouseLinkEndSchema = z.object({ reason: z.string().trim().min(5).max(500) }).strict();
