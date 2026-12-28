import {
  ActivationCodeStatus,
  AssessmentAttemptStatus,
  AssessmentScope,
  AssessmentDeliveryMode,
  CourseStatus,
  EnrollmentStatus,
  ExternalLinkStatus,
  IntegrationDeliveryStatus,
  Prisma,
  UserRole,
  UserStatus,
} from "@prisma/client";
import {
  ORDERZHOUSE_CONTRACT_SCHEMA_VERSION,
  ORDERZHOUSE_EVENTS_PATH,
  type OrderzhouseGrantRequest,
  type OrderzhouseGrantResponse,
  type OrderzhouseQualificationSnapshot,
} from "@studyhouse/shared";
import type { Request } from "express";
import { createHash, createHmac, randomUUID } from "node:crypto";
import { hostname } from "node:os";

import { loadEnv } from "../config/env.js";
import { hashActivationCode, normalizeActivationCode } from "../lib/activationCodeCrypto.js";
import { AppError } from "../lib/AppError.js";
import { signedHeaders } from "../lib/integrationSignature.js";
import { orderzhouseConfig, type OrderzhouseConfig } from "../lib/orderzhouseConfig.js";
import { prisma } from "../lib/prisma.js";
import { redeemActivationCodeInTx } from "./activationRedemption.service.js";
import { writeAuditLog } from "./audit.service.js";
import { computeQualificationForCourse, ensurePolicyVersion, getQualification, isValidEnrollmentStatus, professionalLockReasonOf, setQualificationSyncListener, syncAutomaticQualificationSafe } from "./qualification.service.js";
import { isConsumingAttemptStatus } from "./studentAssessment.service.js";

const PROVIDER = "ORDERZHOUSE";
const TX = { timeout: 30_000, maxWait: 15_000 };
type Link = Prisma.ExternalAccountLinkGetPayload<object>;

function requireConfig(): OrderzhouseConfig {
  const c = orderzhouseConfig();
  if (!c) throw new AppError("NOT_FOUND", "الصفحة غير موجودة.", 404);
  return c;
}
const isUniqueViolation = (e: unknown, field?: string) =>
  e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002" && (!field || JSON.stringify(e.meta?.target ?? "").includes(field));

/* ═══════════════════════════ Activation grants (server-to-server) ═══════════════════════════ */

/**
 * The token is derived, never stored: the same grant always yields the same token (idempotent replies),
 * and the database only holds its hash through the normal ActivationCode mechanism.
 */
function grantToken(grantId: string): string {
  const env = loadEnv();
  return "OZG-" + createHmac("sha256", env.ACTIVATION_CODE_PEPPER ?? env.JWT_ACCESS_SECRET).update(`orderzhouse-grant:${grantId}`).digest("hex").toUpperCase();
}

async function assertApprovedCourse(courseId: string) {
  const course = await prisma.course.findUnique({ where: { id: courseId }, select: { id: true, status: true, qualificationPolicy: { select: { enabled: true, professionalTrack: true } } } });
  // Same answer for unknown and ordinary courses: the partner learns nothing about unrelated content.
  if (!course || !course.qualificationPolicy?.enabled || !course.qualificationPolicy.professionalTrack) throw new AppError("COURSE_NOT_APPROVED", "The course is not an approved qualification track.", 404);
  if (course.status !== CourseStatus.PUBLISHED) throw new AppError("COURSE_NOT_READY", "The qualification track is not open.", 409);
  // An empty student id evaluates the configuration only.
  const probe = (await computeQualificationForCourse(courseId, [""])).get("")!;
  if (probe.configurationIssues.length) throw new AppError("COURSE_NOT_READY", "The qualification track is not completely configured.", 409, probe.configurationIssues);
}

type GrantRow = Prisma.IntegrationActivationGrantGetPayload<{ include: { link: true; activationCode: { select: { status: true } } } }>;

function presentGrant(g: GrantRow, config: OrderzhouseConfig): OrderzhouseGrantResponse {
  const status = g.consumedAt ? "CONSUMED" : g.expiresAt.getTime() <= Date.now() || g.activationCode.status !== ActivationCodeStatus.ACTIVE ? "EXPIRED" : "ISSUED";
  return {
    schemaVersion: ORDERZHOUSE_CONTRACT_SCHEMA_VERSION,
    grantId: g.id,
    linkId: g.link.linkId,
    orderzSubjectId: g.link.subjectId,
    courseId: g.courseId,
    linkStatus: g.link.status,
    grantStatus: status,
    // In the fragment: never sent to a server, proxy log or Referer header.
    activationUrl: status === "ISSUED" ? `${config.clientOrigin}/integrations/orderzhouse#token=${grantToken(g.id)}` : null,
    expiresAt: g.expiresAt.toISOString(),
  };
}

export async function createActivationGrant(input: OrderzhouseGrantRequest, idempotencyKey: string): Promise<{ created: boolean; grant: OrderzhouseGrantResponse }> {
  const config = requireConfig();
  const requestHash = createHash("sha256").update(JSON.stringify([input.linkId, input.orderzSubjectId, input.courseId, input.subjectLabel ?? null])).digest("hex");
  const include = { link: true, activationCode: { select: { status: true } } } as const;
  const replay = async () => {
    const g = await prisma.integrationActivationGrant.findUnique({ where: { idempotencyKey }, include });
    if (!g) return null;
    if (g.requestHash !== requestHash) throw new AppError("IDEMPOTENCY_CONFLICT", "This Idempotency-Key was used for a different request.", 409);
    return { created: false, grant: presentGrant(g, config) };
  };
  const existing = await replay();
  if (existing) return existing;

  await assertApprovedCourse(input.courseId);
  const issuer = await prisma.user.findFirst({ where: { id: config.grantIssuerUserId, status: UserStatus.ACTIVE, role: { in: [UserRole.ADMIN, UserRole.SUPER_ADMIN] } }, select: { id: true } });
  if (!issuer) throw new AppError("INTEGRATION_MISCONFIGURED", "Grant issuer account is not valid.", 503);

  try {
    const grant = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`ozlink:${input.linkId}`}))`;
      let link = await tx.externalAccountLink.findUnique({ where: { linkId: input.linkId } });
      if (link && link.subjectId !== input.orderzSubjectId) throw new AppError("LINK_SUBJECT_MISMATCH", "This linkId belongs to another subject.", 409);
      if (link?.status === ExternalLinkStatus.ENDED) throw new AppError("LINK_ENDED", "This link has ended. Use a new linkId.", 409);
      if (link?.status !== ExternalLinkStatus.ACTIVE) {
        const other = await tx.externalAccountLink.findUnique({ where: { activeSubjectKey: `${PROVIDER}:${input.orderzSubjectId}` }, select: { id: true } });
        if (other) throw new AppError("SUBJECT_ALREADY_LINKED", "This subject already has an active link.", 409);
      }
      link = link
        ? await tx.externalAccountLink.update({ where: { id: link.id }, data: input.subjectLabel ? { subjectLabel: input.subjectLabel } : {} })
        : await tx.externalAccountLink.create({ data: { provider: PROVIDER, linkId: input.linkId, subjectId: input.orderzSubjectId, subjectLabel: input.subjectLabel } });

      // Only the newest unused grant of a link and course stays usable.
      const open = await tx.integrationActivationGrant.findMany({ where: { linkRefId: link.id, courseId: input.courseId, consumedAt: null }, select: { activationCodeId: true } });
      if (open.length) await tx.activationCode.updateMany({ where: { id: { in: open.map((g) => g.activationCodeId) }, status: ActivationCodeStatus.ACTIVE }, data: { status: ActivationCodeStatus.DISABLED } });

      const grantId = randomUUID();
      const expiresAt = new Date(Date.now() + config.grantTtlMs);
      const code = await tx.activationCode.create({
        data: { codeHash: hashActivationCode(normalizeActivationCode(grantToken(grantId))), codePrefix: "OZG-••••", courseId: input.courseId, maxUses: 1, expiresAt, createdById: issuer.id, notes: "OrderzHouse integration grant" },
      });
      return tx.integrationActivationGrant.create({ data: { id: grantId, linkRefId: link.id, courseId: input.courseId, idempotencyKey, requestHash, activationCodeId: code.id, expiresAt }, include });
    }, TX);
    await writeAuditLog({ action: "ORDERZHOUSE_GRANT_ISSUED", entityType: "IntegrationActivationGrant", entityId: grant.id, metadata: { linkId: input.linkId, courseId: input.courseId, expiresAt: grant.expiresAt.toISOString() } });
    return { created: true, grant: presentGrant(grant, config) };
  } catch (e) {
    if (isUniqueViolation(e)) {
      const raced = await replay();
      if (raced) return raced;
      throw new AppError("CONFLICT", "Concurrent request, retry.", 409);
    }
    throw e;
  }
}

/* ═══════════════════════════ Student confirmation (signed-in student) ═══════════════════════════ */

const invalidGrant = () => new AppError("INVALID_GRANT", "رابط التفعيل غير صالح أو منتهي الصلاحية. اطلب رابطًا جديدًا من OrderzHouse.", 400);

async function findGrantByToken(token: string) {
  const code = await prisma.activationCode.findUnique({
    where: { codeHash: hashActivationCode(normalizeActivationCode(token)) },
    include: { integrationGrant: { include: { link: true } }, course: { select: { id: true, title: true, slug: true } } },
  });
  if (!code?.integrationGrant) throw invalidGrant();
  return { code, course: code.course, grant: code.integrationGrant, link: code.integrationGrant.link };
}

/** What the student is about to confirm. Consumes nothing. */
export async function previewGrantForStudent(studentId: string, token: string) {
  requireConfig();
  const { code, course, grant, link } = await findGrantByToken(token);
  const consumedByMe = !!grant.consumedAt && link.studentId === studentId;
  if (!consumedByMe && (grant.consumedAt || code.status !== ActivationCodeStatus.ACTIVE || grant.expiresAt.getTime() <= Date.now() || link.status === ExternalLinkStatus.ENDED)) throw invalidGrant();
  if (link.studentId && link.studentId !== studentId) throw new AppError("GRANT_WRONG_STUDENT", "هذا الرابط مخصص لحساب StudyzHouse آخر.", 403);
  const me = await prisma.user.findUniqueOrThrow({ where: { id: studentId }, select: { fullName: true, email: true } });
  return { course: { title: course.title, slug: course.slug }, orderzhouseAccount: link.subjectLabel, studyzhouseAccount: { fullName: me.fullName, email: me.email }, alreadyLinked: link.status === ExternalLinkStatus.ACTIVE, consumed: consumedByMe, expiresAt: grant.expiresAt.toISOString() };
}

/** Explicit confirmation: links the two accounts and activates the course through the normal activation code. */
export async function confirmGrantForStudent(studentId: string, token: string, req: Request) {
  requireConfig();
  const { course, grant: found } = await findGrantByToken(token);
  await assertApprovedCourse(course.id).catch(() => {
    throw new AppError("COURSE_UNAVAILABLE", "مسار التأهيل غير متاح حاليًا.", 409);
  });
  let result: { outcome: string; linkRefId: string; linkId: string; replay: boolean };
  try {
    result = await prisma.$transaction(async (tx) => {
      const linkId = (await tx.externalAccountLink.findUniqueOrThrow({ where: { id: found.linkRefId }, select: { linkId: true } })).linkId;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`ozlink:${linkId}`}))`;
      const grant = await tx.integrationActivationGrant.findUniqueOrThrow({ where: { id: found.id }, include: { link: true, activationCode: true } });
      const { link } = grant;
      if (link.studentId && link.studentId !== studentId) throw new AppError("GRANT_WRONG_STUDENT", "هذا الرابط مخصص لحساب StudyzHouse آخر.", 403);
      if (link.status === ExternalLinkStatus.ENDED) throw invalidGrant();
      if (grant.consumedAt) return { outcome: grant.outcome!, linkRefId: link.id, linkId, replay: true };
      if (grant.activationCode.status !== ActivationCodeStatus.ACTIVE || grant.expiresAt.getTime() <= Date.now()) throw invalidGrant();
      const student = await tx.user.findFirst({ where: { id: studentId, role: UserRole.STUDENT, status: UserStatus.ACTIVE }, select: { id: true } });
      if (!student) throw new AppError("FORBIDDEN", "حساب الطالب غير نشط.", 403);

      if (link.status === ExternalLinkStatus.PENDING) {
        await tx.externalAccountLink.update({
          where: { id: link.id },
          data: { status: ExternalLinkStatus.ACTIVE, studentId, confirmedAt: new Date(), activeSubjectKey: `${PROVIDER}:${link.subjectId}`, activeStudentKey: `${PROVIDER}:${studentId}` },
        });
      }
      const enrollment = await tx.enrollment.findUnique({ where: { studentId_courseId: { studentId, courseId: grant.courseId } }, select: { status: true } });
      let outcome: string;
      if (enrollment && isValidEnrollmentStatus(enrollment.status)) {
        // Already studying this course: link only, keep all progress, spend no code.
        await tx.activationCode.update({ where: { id: grant.activationCodeId }, data: { status: ActivationCodeStatus.DISABLED } });
        outcome = "ALREADY_ENROLLED";
      } else if (enrollment) {
        // A revocation is a StudyzHouse decision; a partner grant must not silently undo it.
        throw new AppError("ENROLLMENT_REVOKED", "تم إلغاء تسجيلك في هذا المسار. تواصل مع دعم StudyzHouse.", 403);
      } else {
        await redeemActivationCodeInTx(tx, { activationCodeId: grant.activationCodeId, studentId, courseId: grant.courseId, ipAddress: req.ip, userAgent: req.get("user-agent"), viaIntegrationGrant: true });
        outcome = "REDEEMED";
      }
      await tx.integrationActivationGrant.update({ where: { id: grant.id }, data: { consumedAt: new Date(), outcome } });
      return { outcome, linkRefId: link.id, linkId, replay: false };
    }, TX);
  } catch (e) {
    if (isUniqueViolation(e, "activeStudentKey")) throw new AppError("STUDENT_ALREADY_LINKED", "حسابك في StudyzHouse مرتبط مسبقًا بحساب OrderzHouse آخر.", 409);
    if (isUniqueViolation(e, "activeSubjectKey")) throw new AppError("SUBJECT_ALREADY_LINKED", "حساب OrderzHouse هذا مرتبط مسبقًا بحساب آخر.", 409);
    throw e;
  }
  if (!result.replay) {
    await writeAuditLog({ actorId: studentId, action: "ORDERZHOUSE_LINK_CONFIRMED", entityType: "ExternalAccountLink", entityId: result.linkRefId, metadata: { linkId: result.linkId, courseId: course.id, outcome: result.outcome }, req });
  }
  await syncAutomaticQualificationSafe(course.id, [studentId]);
  return { outcome: result.outcome, course: { title: course.title, slug: course.slug } };
}

/** Audited administrative end of a link (wrong account, closed account). OrderzHouse receives a final REVOKED snapshot. */
export async function endLinkAdmin(linkId: string, reason: string, actorId: string, req: Request) {
  const link = await prisma.externalAccountLink.findUnique({ where: { linkId } });
  if (!link) throw new AppError("NOT_FOUND", "الرابط غير موجود.", 404);
  if (link.status === ExternalLinkStatus.ENDED) return { linkId, status: link.status };
  await prisma.$transaction([
    prisma.externalAccountLink.update({ where: { id: link.id }, data: { status: ExternalLinkStatus.ENDED, endedAt: new Date(), endReason: reason, activeSubjectKey: null, activeStudentKey: null } }),
    prisma.activationCode.updateMany({ where: { integrationGrant: { linkRefId: link.id, consumedAt: null } }, data: { status: ActivationCodeStatus.DISABLED } }),
  ]);
  await writeAuditLog({ actorId, action: "ORDERZHOUSE_LINK_ENDED", entityType: "ExternalAccountLink", entityId: link.id, severity: "WARNING", metadata: { linkId, reason }, req });
  for (const courseId of await linkedCourseIds(link.id)) await refreshSnapshot(link.id, courseId);
  return { linkId, status: ExternalLinkStatus.ENDED };
}

/* ═══════════════════════════ Snapshots ═══════════════════════════ */

/** Only courses the student confirmed through a grant are ever shared. */
async function linkedCourseIds(linkRefId: string): Promise<string[]> {
  return (await prisma.integrationActivationGrant.findMany({ where: { linkRefId, consumedAt: { not: null } }, distinct: ["courseId"], select: { courseId: true } })).map((g) => g.courseId);
}

type SnapshotState = Omit<OrderzhouseQualificationSnapshot, "eventId" | "revision" | "updatedAt">;

async function buildState(link: Link & { studentId: string }, courseId: string, tx: Prisma.TransactionClient): Promise<SnapshotState> {
  const { studentId } = link;
  const [user, q, policyVersion, achieved, final] = await Promise.all([
    tx.user.findUnique({ where: { id: studentId }, select: { status: true } }),
    getQualification(studentId, courseId, tx),
    ensurePolicyVersion(courseId, tx),
    tx.learningEvent.findFirst({ where: { studentId, courseId, type: "QUALIFICATION_ACHIEVED" }, orderBy: { receivedAt: "desc" }, select: { receivedAt: true } }),
    tx.assessment.findFirst({ where: { courseId, scope: AssessmentScope.COURSE_FINAL, deliveryMode: AssessmentDeliveryMode.QUIZ, isEnabled: true }, select: { maxAttempts: true, attempts: { where: { studentId }, select: { status: true, expiresAt: true } } } }),
  ]);
  const required = q.tasks.filter((t) => t.isRequired);
  const passed = required.filter((t) => t.passed);

  let finalAssessmentStatus: SnapshotState["finalAssessmentStatus"];
  if (!final || q.configurationIssues.includes("NO_AUTO_GRADED_FINAL")) finalAssessmentStatus = "NOT_CONFIGURED";
  else if (q.finalAssessment.passed) finalAssessmentStatus = "PASSED";
  else if (final.attempts.some((a) => a.status === AssessmentAttemptStatus.IN_PROGRESS && (!a.expiresAt || a.expiresAt.getTime() > Date.now()))) finalAssessmentStatus = "IN_PROGRESS";
  else if (final.attempts.filter((a) => isConsumingAttemptStatus(a.status)).length >= final.maxAttempts) finalAssessmentStatus = "ATTEMPTS_EXHAUSTED";
  else if (professionalLockReasonOf(q)) finalAssessmentStatus = "LOCKED";
  else finalAssessmentStatus = final.attempts.length ? "FAILED" : "AVAILABLE";

  const revoked = link.status !== ExternalLinkStatus.ACTIVE || user?.status !== UserStatus.ACTIVE;
  // Only the strict track is ever reported as a professional qualification.
  const live = !q.policy?.enabled || !q.policy.professionalTrack ? "NOT_CONFIGURED" : q.status === "MANUAL_REVIEW_REQUIRED" ? "IN_PROGRESS" : q.status;
  const qualificationStatus: SnapshotState["qualificationStatus"] = revoked ? "REVOKED" : live;
  return {
    schemaVersion: ORDERZHOUSE_CONTRACT_SCHEMA_VERSION,
    linkId: link.linkId,
    orderzSubjectId: link.subjectId,
    studentId,
    courseId,
    enrollmentId: q.enrollment?.id ?? null,
    enrollmentStatus: q.enrollment?.status ?? "NONE",
    policyVersion,
    requiredLessons: q.lessons.total,
    completedRequiredLessons: q.lessons.completed,
    requiredTasks: required.length,
    passedRequiredTasks: passed.length,
    finalAssessmentStatus,
    qualificationStatus,
    evidenceType: passed.length === 0 ? "NONE" : passed.some((t) => t.mockEvidence) ? "MOCK" : "REAL_AUTOMATIC",
    qualifiedAt: qualificationStatus === "QUALIFIED" ? (achieved?.receivedAt.toISOString() ?? null) : null,
  };
}

/**
 * Record the current state as a new revision when (and only when) something changed. The row is at once the
 * versioned snapshot served by GET and the outbox entry of the event, so both share one revision sequence.
 */
export async function refreshSnapshot(linkRefId: string, courseId: string): Promise<OrderzhouseQualificationSnapshot | null> {
  return prisma.$transaction(async (tx) => {
    // Lock first, then read: a slower trigger can never overwrite a newer state with an older one.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`ozsnap:${linkRefId}:${courseId}`}))`;
    const link = await tx.externalAccountLink.findUnique({ where: { id: linkRefId } });
    const last = await tx.integrationQualificationEvent.findFirst({ where: { linkRefId, courseId }, orderBy: { revision: "desc" } });
    const lastPayload = (last?.payload as unknown as OrderzhouseQualificationSnapshot) ?? null;
    if (!link?.studentId) return lastPayload;
    // After the end of a link nothing further about the student is shared.
    if (link.status === ExternalLinkStatus.ENDED && lastPayload?.qualificationStatus === "REVOKED") return lastPayload;
    const state = await buildState({ ...link, studentId: link.studentId }, courseId, tx);
    const stateHash = createHash("sha256").update(JSON.stringify(state)).digest("hex");
    if (last?.stateHash === stateHash) return lastPayload;
    const payload: OrderzhouseQualificationSnapshot = { eventId: randomUUID(), revision: (last?.revision ?? 0) + 1, updatedAt: new Date().toISOString(), ...state };
    await tx.integrationQualificationEvent.create({ data: { eventId: payload.eventId, linkRefId, courseId, revision: payload.revision, stateHash, payload } });
    return payload;
  }, TX);
}

/** Authenticated status retrieval: recomputes first, so it is authoritative even if an event was never delivered. */
export async function getQualificationSnapshot(linkId: string, courseId: string): Promise<OrderzhouseQualificationSnapshot> {
  requireConfig();
  const link = await prisma.externalAccountLink.findUnique({ where: { linkId } });
  if (!link || link.provider !== PROVIDER) throw new AppError("LINK_NOT_FOUND", "Unknown linkId.", 404);
  if (link.status === ExternalLinkStatus.PENDING) throw new AppError("LINK_NOT_CONFIRMED", "The student has not confirmed this link yet.", 409);
  if (!(await linkedCourseIds(link.id)).includes(courseId)) throw new AppError("QUALIFICATION_NOT_FOUND", "This link has no activated grant for the course.", 404);
  if (link.status === ExternalLinkStatus.ACTIVE && link.studentId) await syncAutomaticQualificationSafe(courseId, [link.studentId]);
  const s = await refreshSnapshot(link.id, courseId);
  if (!s) throw new AppError("QUALIFICATION_NOT_FOUND", "No qualification snapshot is available.", 404);
  return s;
}

async function onQualificationSync(courseId: string, studentIds: string[]): Promise<void> {
  if (!orderzhouseConfig()) return;
  const links = await prisma.externalAccountLink.findMany({
    where: { status: ExternalLinkStatus.ACTIVE, studentId: { in: studentIds }, grants: { some: { courseId, consumedAt: { not: null } } } },
    select: { id: true },
  });
  for (const l of links) await refreshSnapshot(l.id, courseId);
}
setQualificationSyncListener(onQualificationSync);

/* ═══════════════════════════ Outbox delivery ═══════════════════════════ */

const WORKER_ID = `${hostname()}:${process.pid}`;
const MAX_DELIVERY_ATTEMPTS = 20;
const STALE_DELIVERY_LOCK_MS = 2 * 60_000;
const DELIVERY_TIMEOUT_MS = 10_000;

/** Deliver due events. Safe with several API replicas (SKIP LOCKED); at-least-once, receivers deduplicate by eventId. */
export async function deliverDueEvents(max = 10, fetchImpl: typeof fetch = fetch): Promise<{ delivered: number; failed: number }> {
  const config = orderzhouseConfig();
  const out = { delivered: 0, failed: 0 };
  if (!config) return out;
  for (let i = 0; i < max; i++) {
    const [row] = await prisma.$queryRaw<{ id: string; payload: unknown; attempts: number }[]>`
      UPDATE "IntegrationQualificationEvent" SET "lockedAt" = (now() AT TIME ZONE 'UTC'), "lockedBy" = ${WORKER_ID}, attempts = attempts + 1
      WHERE id = (
        SELECT id FROM "IntegrationQualificationEvent"
        WHERE status = 'PENDING' AND "nextAttemptAt" <= (now() AT TIME ZONE 'UTC')
          AND ("lockedAt" IS NULL OR "lockedAt" < (now() AT TIME ZONE 'UTC') - (${STALE_DELIVERY_LOCK_MS}::int * interval '1 millisecond'))
        ORDER BY "nextAttemptAt", revision
        FOR UPDATE SKIP LOCKED LIMIT 1
      )
      RETURNING id, payload, attempts`;
    if (!row) break;
    const body = JSON.stringify(row.payload);
    let error: string | null = null;
    try {
      const res = await fetchImpl(config.baseUrl + ORDERZHOUSE_EVENTS_PATH, {
        method: "POST",
        headers: { "content-type": "application/json", ...signedHeaders(config.outbound, { method: "POST", path: ORDERZHOUSE_EVENTS_PATH, body }) },
        body,
        redirect: "error",
        signal: AbortSignal.timeout(DELIVERY_TIMEOUT_MS),
      });
      await res.body?.cancel();
      if (!res.ok) error = `HTTP_${res.status}`;
    } catch (e) {
      error = e instanceof Error ? e.name : "NETWORK_ERROR";
    }
    const mine = { id: row.id, lockedBy: WORKER_ID, status: IntegrationDeliveryStatus.PENDING };
    if (!error) {
      await prisma.integrationQualificationEvent.updateMany({ where: mine, data: { status: IntegrationDeliveryStatus.DELIVERED, deliveredAt: new Date(), lockedAt: null, lockedBy: null, lastError: null } });
      out.delivered++;
    } else {
      const dead = row.attempts >= MAX_DELIVERY_ATTEMPTS;
      const delay = Math.min(60 * 60_000, 30_000 * 2 ** (row.attempts - 1));
      await prisma.integrationQualificationEvent.updateMany({
        where: mine,
        data: { status: dead ? IntegrationDeliveryStatus.DEAD : IntegrationDeliveryStatus.PENDING, nextAttemptAt: new Date(Date.now() + delay), lockedAt: null, lockedBy: null, lastError: error },
      });
      out.failed++;
    }
  }
  return out;
}

/**
 * Periodic reconciliation: re-derives every active link (covers suspended accounts and changes without a hook),
 * revives the latest snapshot of a link if its delivery was given up, and clears expired nonces.
 */
export async function reconcileOrderzhouse(): Promise<void> {
  if (!orderzhouseConfig()) return;
  await prisma.integrationNonce.deleteMany({ where: { expiresAt: { lt: new Date() } } });
  const pairs = await prisma.integrationActivationGrant.findMany({ where: { consumedAt: { not: null } }, distinct: ["linkRefId", "courseId"], select: { linkRefId: true, courseId: true } });
  for (const p of pairs) {
    try {
      const link = await prisma.externalAccountLink.findUnique({ where: { id: p.linkRefId }, select: { status: true, studentId: true } });
      // Records any missed transition first, then the snapshot (through the sync listener).
      if (link?.status === ExternalLinkStatus.ACTIVE && link.studentId) await syncAutomaticQualificationSafe(p.courseId, [link.studentId]);
      else await refreshSnapshot(p.linkRefId, p.courseId);
      const last = await prisma.integrationQualificationEvent.findFirst({ where: p, orderBy: { revision: "desc" }, select: { id: true, status: true } });
      if (last?.status === IntegrationDeliveryStatus.DEAD) {
        await prisma.integrationQualificationEvent.update({ where: { id: last.id }, data: { status: IntegrationDeliveryStatus.PENDING, attempts: 0, nextAttemptAt: new Date() } });
      }
    } catch (e) {
      console.error("[orderzhouse] reconcile failed for one link", e instanceof Error ? e.message : e);
    }
  }
}
