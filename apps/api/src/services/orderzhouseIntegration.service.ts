import {
  ActivationCodeStatus,
  AssessmentAttemptStatus,
  AssessmentDeliveryMode,
  AssessmentScope,
  CourseStatus,
  ExternalLinkStatus,
  IntegrationCandidateState,
  IntegrationDeliveryStatus,
  IntegrationGrantState,
  Prisma,
  UserRole,
  UserStatus,
} from "@prisma/client";
import {
  ORDERZHOUSE_CONTRACT_SCHEMA_VERSION,
  ORDERZHOUSE_EVENTS_PATH,
  orderzhouseErrorSchema,
  orderzhouseEventAckSchema,
  orderzhouseQualificationSnapshotSchema,
  type OrderzhouseConfirmRequest,
  type OrderzhouseGrantRequest,
  type OrderzhouseGrantResponse,
  type OrderzhouseLinkState,
  type OrderzhouseLinkStatus,
  type OrderzhouseQualificationSnapshot,
  type OrderzhouseRevokeRequest,
} from "@studyhouse/shared";
import type { Request } from "express";
import { createHash, randomUUID } from "node:crypto";
import { hostname } from "node:os";

import { hashActivationCode, normalizeActivationCode } from "../lib/activationCodeCrypto.js";
import { AppError } from "../lib/AppError.js";
import { MAX_CLOCK_SKEW_SECONDS, signaturesMatch, signedHeaders } from "../lib/integrationSignature.js";
import { digestOperation, hashBrowserToken, hashConfirmationCode, newBrowserToken, newConfirmationCode, openToken, sealToken } from "../lib/linkingCrypto.js";
import { orderzhouseConfig, type OrderzhouseConfig } from "../lib/orderzhouseConfig.js";
import { prisma } from "../lib/prisma.js";
import { redeemActivationCodeInTx } from "./activationRedemption.service.js";
import { writeAuditLog } from "./audit.service.js";
import { practicalAiAvailable } from "./practicalAssignment.service.js";
import {
  announceTransition,
  getPolicyVersionState,
  isValidEnrollmentStatus,
  professionalAttemptRules,
  professionalLockReasonOf,
  setQualificationSyncListener,
  settleQualificationInTx,
  type QualificationResult,
} from "./qualification.service.js";
import { countingAttempts } from "./studentAssessment.service.js";

const PROVIDER = "ORDERZHOUSE";
const TX = { timeout: 30_000, maxWait: 15_000 };
const GRANT_MAX_MS = 72 * 3_600_000;
const BROWSER_TOKEN_MS = 30 * 60_000;
const CONFIRMATION_MS = 10 * 60_000;
const MAX_CODE_FAILURES = 5;

type Tx = Prisma.TransactionClient;
type Link = Prisma.ExternalAccountLinkGetPayload<object>;
type Grant = Prisma.IntegrationActivationGrantGetPayload<object>;
type Candidate = Prisma.IntegrationLinkCandidateGetPayload<object>;

function requireConfig(): OrderzhouseConfig {
  const c = orderzhouseConfig();
  if (!c) throw new AppError("INTEGRATION_DISABLED", "الربط مع OrderzHouse غير متاح حاليًا.", 404);
  return c;
}
const isUniqueViolation = (e: unknown, field?: string) =>
  e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002" && (!field || JSON.stringify(e.meta?.target ?? "").includes(field));
/** One lock per link serializes grants, consent, confirmation, end and snapshots. Always taken before any other lock. */
const lockLink = (tx: Tx, linkId: string) => tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`ozlink:${linkId}`}))`;

/* ═══════════════════════════ Course approval ═══════════════════════════ */

/** The database part of the evidence rules must exist: without it a restored enrollment would revive old evidence. */
async function evidenceTriggerInstalled(): Promise<boolean> {
  const [r] = await prisma.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM pg_trigger WHERE tgname = 'enrollment_evidence_reset' AND tgenabled <> 'D' AND NOT tgisinternal`;
  return Number(r?.n ?? 0) > 0;
}

async function assertCourseAcceptsGrants(courseId: string, policyVersion: number): Promise<void> {
  const course = await prisma.course.findUnique({ where: { id: courseId }, select: { status: true } });
  const state = course && (await getPolicyVersionState(courseId));
  // Same answer for unknown and ordinary courses: the partner learns nothing about unrelated content.
  if (!state?.professional) throw new AppError("COURSE_NOT_APPROVED", "The course is not an approved qualification track.", 404);
  const ready = course!.status === CourseStatus.PUBLISHED && !state.configurationIssues.length && state.approvedVersion != null && state.matchesApproved && (await practicalAiAvailable()) && (await evidenceTriggerInstalled());
  if (!ready) throw new AppError("COURSE_NOT_READY", "The qualification track is not ready.", 409);
  if (state.approvedVersion !== policyVersion) throw new AppError("COURSE_POLICY_NOT_ACCEPTED", "This policy version is not accepted for new grants.", 422);
}

/* ═══════════════════════════ Link state ═══════════════════════════ */

/** Applies expiry. Must run under the link lock. */
async function expireStale(tx: Tx, linkRefId: string, now = new Date()): Promise<void> {
  const stale = await tx.integrationLinkCandidate.findMany({ where: { linkRefId, state: IntegrationCandidateState.PENDING, expiresAt: { lte: now } }, select: { id: true, grantId: true } });
  if (stale.length) {
    await tx.integrationLinkCandidate.updateMany({ where: { id: { in: stale.map((c) => c.id) } }, data: { state: IntegrationCandidateState.CANCELLED } });
    await tx.integrationActivationGrant.updateMany({ where: { id: { in: stale.map((c) => c.grantId) }, state: IntegrationGrantState.AWAITING_CONFIRMATION }, data: { state: IntegrationGrantState.EXPIRED } });
  }
  await tx.integrationActivationGrant.updateMany({ where: { linkRefId, state: IntegrationGrantState.ISSUED, tokenExpiresAt: { lte: now } }, data: { state: IntegrationGrantState.EXPIRED, tokenCipher: null } });
}

/** Cancels everything that is still open on a link. */
async function closeOpenGrants(tx: Tx, linkRefId: string, state: IntegrationGrantState): Promise<void> {
  await tx.integrationLinkCandidate.updateMany({ where: { linkRefId, state: IntegrationCandidateState.PENDING }, data: { state: IntegrationCandidateState.CANCELLED } });
  await tx.integrationActivationGrant.updateMany({ where: { linkRefId, state: { in: [IntegrationGrantState.ISSUED, IntegrationGrantState.AWAITING_CONFIRMATION] } }, data: { state, tokenCipher: null } });
}

const pendingCandidate = (tx: Tx, linkRefId: string) => tx.integrationLinkCandidate.findFirst({ where: { linkRefId, state: IntegrationCandidateState.PENDING } });

const linkStatusOf = (link: Link, candidate: Candidate | null): OrderzhouseLinkStatus =>
  link.status === ExternalLinkStatus.PENDING ? (candidate ? "AWAITING_OH_CONFIRMATION" : "PENDING") : link.status;

async function presentLink(tx: Tx, link: Link, config: OrderzhouseConfig): Promise<OrderzhouseLinkState> {
  const candidate = link.status === ExternalLinkStatus.PENDING ? await pendingCandidate(tx, link.id) : null;
  const active = link.status === ExternalLinkStatus.ACTIVE;
  const course = active ? await tx.course.findUnique({ where: { id: link.courseId }, select: { slug: true } }) : null;
  return {
    schemaVersion: ORDERZHOUSE_CONTRACT_SCHEMA_VERSION,
    linkId: link.linkId,
    orderzSubjectId: link.subjectId,
    courseId: link.courseId,
    policyVersion: link.policyVersion,
    grantId: link.currentGrantId,
    linkStatus: linkStatusOf(link, candidate),
    studentId: candidate?.studentId ?? link.studentId,
    enrollmentId: link.enrollmentId,
    candidateId: candidate?.id ?? null,
    confirmationExpiresAt: candidate?.expiresAt.toISOString() ?? null,
    confirmationOperationId: link.confirmationOperationId,
    continueUrl: active ? `${config.browserOrigin}/learn/${encodeURIComponent(course?.slug ?? link.courseId)}` : null,
  };
}

const findLink = async (tx: Tx, linkId: string) => {
  const link = await tx.externalAccountLink.findUnique({ where: { linkId } });
  if (!link || link.provider !== PROVIDER) throw new AppError("LINK_NOT_FOUND", "Unknown linkId.", 404);
  return link;
};

export async function getLinkState(linkId: string): Promise<OrderzhouseLinkState> {
  const config = requireConfig();
  return prisma.$transaction(async (tx) => {
    await lockLink(tx, linkId);
    const link = await findLink(tx, linkId);
    await expireStale(tx, link.id);
    return presentLink(tx, link, config);
  }, TX);
}

/* ═══════════════════════════ Step A: activation grants (server-to-server) ═══════════════════════════ */

async function presentGrant(tx: Tx, grant: Grant, link: Link, config: OrderzhouseConfig): Promise<OrderzhouseGrantResponse> {
  let state = grant.state;
  const token = state === IntegrationGrantState.ISSUED && grant.tokenCipher ? openToken(config.linkingSecret, grant.id, grant.tokenCipher) : null;
  // Unreadable after a change of the linking secret: a new grant is needed.
  if (state === IntegrationGrantState.ISSUED && !token) state = IntegrationGrantState.EXPIRED;
  return {
    schemaVersion: ORDERZHOUSE_CONTRACT_SCHEMA_VERSION,
    linkId: link.linkId,
    orderzSubjectId: link.subjectId,
    courseId: grant.courseId,
    policyVersion: grant.policyVersion,
    grantId: grant.id,
    linkStatus: linkStatusOf(link, link.status === ExternalLinkStatus.PENDING ? await pendingCandidate(tx, link.id) : null),
    grantStatus: state,
    // In the fragment: never sent to a server, proxy log or Referer header.
    activationUrl: token ? `${config.browserOrigin}/integrations/orderzhouse#token=${token}` : null,
    expiresAt: grant.expiresAt.toISOString(),
    activationExpiresAt: token ? grant.tokenExpiresAt.toISOString() : null,
  };
}

export async function createActivationGrant(input: OrderzhouseGrantRequest): Promise<{ created: boolean; grant: OrderzhouseGrantResponse }> {
  const config = requireConfig();
  const issuedAt = new Date(input.issuedAt);
  const expiresAt = new Date(input.expiresAt);
  const requestHash = createHash("sha256").update(JSON.stringify([input.linkId, input.orderzSubjectId, input.courseId, input.policyVersion, issuedAt.getTime(), expiresAt.getTime()])).digest("hex");

  const replay = async () => {
    const existing = await prisma.integrationActivationGrant.findUnique({ where: { id: input.grantId }, include: { link: true } });
    if (!existing) return null;
    if (existing.requestHash !== requestHash) throw new AppError("IDEMPOTENCY_CONFLICT", "This grantId was used for a different request.", 409);
    return prisma.$transaction(async (tx) => {
      await lockLink(tx, input.linkId);
      await expireStale(tx, existing.linkRefId);
      const g = await tx.integrationActivationGrant.findUniqueOrThrow({ where: { id: input.grantId }, include: { link: true } });
      return { created: false, grant: await presentGrant(tx, g, g.link, config) };
    }, TX);
  };
  const existing = await replay();
  if (existing) return existing;

  const now = Date.now();
  const fresh = Math.abs(now - issuedAt.getTime()) <= MAX_CLOCK_SKEW_SECONDS * 1000 && expiresAt > issuedAt && expiresAt.getTime() > now && expiresAt.getTime() - issuedAt.getTime() <= GRANT_MAX_MS;
  if (!fresh) throw new AppError("VALIDATION_ERROR", "issuedAt or expiresAt is outside the accepted window.", 400);
  await assertCourseAcceptsGrants(input.courseId, input.policyVersion);

  try {
    const grant = await prisma.$transaction(async (tx) => {
      await lockLink(tx, input.linkId);
      const old = await tx.externalAccountLink.findUnique({ where: { linkId: input.linkId } });
      if (old && old.subjectId !== input.orderzSubjectId) throw new AppError("LINK_SUBJECT_MISMATCH", "This linkId belongs to another subject.", 409);
      if (old?.status === ExternalLinkStatus.ENDED) throw new AppError("LINK_ENDED", "This link has ended. Use a new linkId.", 409);
      // Covers this link too: a linked learner continues without another grant.
      const active = await tx.externalAccountLink.findUnique({ where: { activeSubjectKey: `${PROVIDER}:${input.orderzSubjectId}` }, select: { id: true } });
      if (active) throw new AppError("SUBJECT_ALREADY_LINKED", "This subject already has an active link.", 409);

      const data = { courseId: input.courseId, policyVersion: input.policyVersion, currentGrantId: input.grantId };
      const link = old
        ? await tx.externalAccountLink.update({ where: { id: old.id }, data })
        : await tx.externalAccountLink.create({ data: { provider: PROVIDER, linkId: input.linkId, subjectId: input.orderzSubjectId, ...data } });
      await expireStale(tx, link.id);
      await closeOpenGrants(tx, link.id, IntegrationGrantState.SUPERSEDED);

      const token = newBrowserToken();
      const g = await tx.integrationActivationGrant.create({
        data: {
          id: input.grantId, linkRefId: link.id, courseId: input.courseId, policyVersion: input.policyVersion, requestHash, issuedAt, expiresAt,
          tokenHash: hashBrowserToken(token), tokenCipher: sealToken(config.linkingSecret, input.grantId, token), tokenExpiresAt: new Date(Math.min(Date.now() + BROWSER_TOKEN_MS, expiresAt.getTime())),
        },
      });
      return presentGrant(tx, g, link, config);
    }, TX);
    await writeAuditLog({ action: "ORDERZHOUSE_GRANT_ISSUED", entityType: "IntegrationActivationGrant", entityId: input.grantId, metadata: { linkId: input.linkId, courseId: input.courseId, policyVersion: input.policyVersion, expiresAt: grant.expiresAt } });
    return { created: true, grant };
  } catch (e) {
    if (isUniqueViolation(e)) {
      const raced = await replay();
      if (raced) return raced;
      throw new AppError("TEMPORARILY_UNAVAILABLE", "Concurrent request, retry.", 503);
    }
    throw e;
  }
}

/* ═══════════════════════════ Step B: consent of the signed-in student (candidate only) ═══════════════════════════ */

const invalidGrant = () => new AppError("INVALID_GRANT", "رابط التفعيل غير صالح أو منتهي الصلاحية. اطلب رابطًا جديدًا من OrderzHouse.", 400);
const revokedEnrollment = (status = 409) => new AppError("ENROLLMENT_REVOKED", "تم إلغاء تسجيلك في هذا المسار. تواصل مع دعم StudyzHouse.", status);

/** Reads the token's grant and everything that would stop this student. Consumes nothing. */
async function checkConsent(db: Tx, studentId: string, token: string) {
  const now = new Date();
  const grant = await db.integrationActivationGrant.findUnique({ where: { tokenHash: hashBrowserToken(token) }, include: { link: true } });
  if (!grant || grant.state !== IntegrationGrantState.ISSUED || grant.tokenExpiresAt <= now || grant.expiresAt <= now || grant.link.status !== ExternalLinkStatus.PENDING || grant.link.currentGrantId !== grant.id) throw invalidGrant();
  const [student, course, linked, enrollment, former] = await Promise.all([
    db.user.findFirst({ where: { id: studentId, role: UserRole.STUDENT, status: UserStatus.ACTIVE }, select: { fullName: true, email: true } }),
    db.course.findUnique({ where: { id: grant.courseId }, select: { title: true, slug: true, status: true } }),
    db.externalAccountLink.findUnique({ where: { activeStudentKey: `${PROVIDER}:${studentId}` }, select: { id: true } }),
    db.enrollment.findUnique({ where: { studentId_courseId: { studentId, courseId: grant.courseId } }, select: { status: true } }),
    formerLinkEnd(db, studentId, grant.courseId),
  ]);
  if (!student) throw new AppError("FORBIDDEN", "حساب الطالب غير نشط.", 403);
  if (!course || course.status !== CourseStatus.PUBLISHED) throw new AppError("COURSE_UNAVAILABLE", "مسار التأهيل غير متاح حاليًا.", 409);
  if (linked) throw new AppError("STUDENT_ALREADY_LINKED", "حسابك في StudyzHouse مرتبط مسبقًا بحساب OrderzHouse.", 409);
  if (enrollment && !isValidEnrollmentStatus(enrollment.status)) throw revokedEnrollment();
  return { grant, link: grant.link, student, course, alreadyEnrolled: !!enrollment, startsNewCycle: !!former };
}

/** Evidence shared through an earlier link never moves on by itself, not even to the same subject. */
async function formerLinkEnd(db: Tx, studentId: string, courseId: string): Promise<Date | null> {
  const l = await db.externalAccountLink.findFirst({ where: { provider: PROVIDER, studentId, courseId, status: ExternalLinkStatus.ENDED, confirmedAt: { not: null } }, orderBy: { endedAt: "desc" }, select: { endedAt: true } });
  return l?.endedAt ?? null;
}

const linkReference = (linkId: string) => linkId.slice(-8).toUpperCase();

/** What the student is about to agree to. */
export async function previewGrantForStudent(studentId: string, token: string) {
  requireConfig();
  const c = await checkConsent(prisma, studentId, token);
  return {
    course: { title: c.course.title, slug: c.course.slug },
    linkReference: linkReference(c.link.linkId),
    studyzhouseAccount: { fullName: c.student.fullName, email: c.student.email },
    alreadyEnrolled: c.alreadyEnrolled,
    startsNewCycle: c.startsNewCycle,
    expiresAt: c.grant.tokenExpiresAt.toISOString(),
  };
}

/**
 * Explicit consent. Spends the browser token and creates a candidate: no link, no enrollment, nothing shared.
 * The confirmation code is returned here once and never again; only a keyed hash is stored.
 */
export async function consentForStudent(studentId: string, token: string, req: Request) {
  const config = requireConfig();
  const { link: found } = await checkConsent(prisma, studentId, token);
  const code = newConfirmationCode();
  const candidate = await prisma.$transaction(async (tx) => {
    await lockLink(tx, found.linkId);
    const { grant, link } = await checkConsent(tx, studentId, token);
    const id = randomUUID();
    await tx.integrationActivationGrant.update({ where: { id: grant.id }, data: { state: IntegrationGrantState.AWAITING_CONFIRMATION, tokenCipher: null } });
    return tx.integrationLinkCandidate.create({
      data: { id, linkRefId: link.id, grantId: grant.id, studentId, codeHash: hashConfirmationCode(config.linkingSecret, id, code), expiresAt: new Date(Math.min(Date.now() + CONFIRMATION_MS, grant.expiresAt.getTime())) },
    });
  }, TX);
  await writeAuditLog({ actorId: studentId, action: "ORDERZHOUSE_LINK_CONSENTED", entityType: "ExternalAccountLink", entityId: candidate.linkRefId, metadata: { linkId: found.linkId, candidateId: candidate.id }, req });
  return { linkReference: linkReference(found.linkId), confirmationCode: code, confirmationExpiresAt: candidate.expiresAt.toISOString(), continuationUrl: config.continuationUrl };
}

/** The student's own link, for the waiting screen. Never contains the code. */
export async function getStudentLinkStatus(studentId: string) {
  requireConfig();
  const active = await prisma.externalAccountLink.findUnique({ where: { activeStudentKey: `${PROVIDER}:${studentId}` } });
  const waiting = active ? null : await prisma.integrationLinkCandidate.findFirst({ where: { studentId, state: IntegrationCandidateState.PENDING, expiresAt: { gt: new Date() } }, orderBy: { createdAt: "desc" }, include: { link: true } });
  const link = active ?? waiting?.link;
  const course = link ? await prisma.course.findUnique({ where: { id: link.courseId }, select: { title: true, slug: true } }) : null;
  return {
    status: active ? ("ACTIVE" as const) : waiting ? ("AWAITING_OH_CONFIRMATION" as const) : ("NONE" as const),
    linkReference: link ? linkReference(link.linkId) : null,
    confirmationExpiresAt: waiting?.expiresAt.toISOString() ?? null,
    course,
  };
}

/* ═══════════════════════════ Step C: confirmation by OrderzHouse ═══════════════════════════ */

const operationFields = (b: OrderzhouseConfirmRequest | OrderzhouseRevokeRequest) => Object.entries(b).sort(([a], [z]) => (a < z ? -1 : 1));

/** True when this exact operation was already completed; an operation id can never be reused for something else. */
async function isRepeatedOperation(tx: Tx, operationId: string, kind: string, linkId: string, requestHash: string): Promise<boolean> {
  const op = await tx.integrationOperation.findUnique({ where: { operationId } });
  if (!op) return false;
  if (op.kind !== kind || op.linkId !== linkId || op.requestHash !== requestHash) throw new AppError("IDEMPOTENCY_CONFLICT", "This operationId was used for a different request.", 409);
  return true;
}

export async function confirmLink(body: OrderzhouseConfirmRequest): Promise<OrderzhouseLinkState> {
  const config = requireConfig();
  const requestHash = digestOperation(config.linkingSecret, operationFields(body));
  type Done = { state: OrderzhouseLinkState; linkRefId?: string; outcome?: string; change?: Awaited<ReturnType<typeof settleQualificationInTx>>["change"] };
  let done: Done | { error: AppError };
  try {
    done = await prisma.$transaction(async (tx): Promise<Done | { error: AppError }> => {
      await lockLink(tx, body.linkId);
      const link = await findLink(tx, body.linkId);
      if (link.subjectId !== body.orderzSubjectId) throw new AppError("LINK_SUBJECT_MISMATCH", "This linkId belongs to another subject.", 409);
      if (await isRepeatedOperation(tx, body.operationId, "CONFIRM", body.linkId, requestHash)) return { state: await presentLink(tx, link, config) };
      if (link.status === ExternalLinkStatus.ENDED) throw new AppError("LINK_ENDED", "This link has ended.", 409);
      if (link.status === ExternalLinkStatus.ACTIVE) throw new AppError("SUBJECT_ALREADY_LINKED", "This link was already confirmed by another operation.", 409);
      if (link.courseId !== body.courseId || link.policyVersion !== body.policyVersion) throw new AppError("COURSE_POLICY_NOT_ACCEPTED", "The course or policy version does not match the link.", 422);

      const expired = () => new AppError("CANDIDATE_EXPIRED", "The confirmation has expired. A new grant is required.", 409);
      const invalid = () => new AppError("CONFIRMATION_INVALID", "The confirmation could not be accepted.", 403);
      const candidate = await tx.integrationLinkCandidate.findFirst({ where: { id: body.candidateId, linkRefId: link.id } });
      if (!candidate) throw (await pendingCandidate(tx, link.id)) ? invalid() : new AppError("LINK_NOT_CONFIRMED", "The student has not consented yet.", 409);
      if (candidate.state !== IntegrationCandidateState.PENDING || candidate.expiresAt <= new Date()) {
        await expireStale(tx, link.id);
        return { error: expired() };
      }
      if (candidate.grantId !== body.grantId || link.currentGrantId !== body.grantId) throw invalid();
      if (candidate.studentId !== body.studentId) throw new AppError("STUDENT_MISMATCH", "The student does not match the candidate.", 422);
      if (!signaturesMatch(candidate.codeHash, hashConfirmationCode(config.linkingSecret, candidate.id, body.confirmationCode))) {
        // Returned, not thrown: the failure count must survive.
        const { failedAttempts } = await tx.integrationLinkCandidate.update({ where: { id: candidate.id }, data: { failedAttempts: { increment: 1 } } });
        if (failedAttempts < MAX_CODE_FAILURES) return { error: invalid() };
        await closeOpenGrants(tx, link.id, IntegrationGrantState.REVOKED);
        return { error: expired() };
      }

      const { studentId } = candidate;
      const [student, course] = await Promise.all([
        tx.user.findFirst({ where: { id: studentId, role: UserRole.STUDENT, status: UserStatus.ACTIVE }, select: { id: true } }),
        tx.course.findFirst({ where: { id: link.courseId, status: CourseStatus.PUBLISHED, qualificationPolicy: { enabled: true, professionalTrack: true } }, select: { id: true } }),
      ]);
      if (!student) throw expired();
      if (!course) throw new AppError("COURSE_NOT_READY", "The qualification track is not open.", 409);

      // The unique keys decide races between two links of one student or one subject.
      await tx.externalAccountLink.update({ where: { id: link.id }, data: { status: ExternalLinkStatus.ACTIVE, studentId, confirmedAt: new Date(), activeSubjectKey: `${PROVIDER}:${link.subjectId}`, activeStudentKey: `${PROVIDER}:${studentId}` } });

      const key = { studentId_courseId: { studentId, courseId: link.courseId } };
      let enrollment = await tx.enrollment.findUnique({ where: key });
      // A revocation is a StudyzHouse decision; a partner grant must not silently undo it.
      if (enrollment && !isValidEnrollmentStatus(enrollment.status)) throw revokedEnrollment();
      let outcome = "ALREADY_ENROLLED";
      if (!enrollment) {
        const issuer = await tx.user.findFirst({ where: { id: config.grantIssuerUserId, status: UserStatus.ACTIVE, role: { in: [UserRole.ADMIN, UserRole.SUPER_ADMIN] } }, select: { id: true } });
        if (!issuer) throw new AppError("INTEGRATION_MISCONFIGURED", "Grant issuer account is not valid.", 503);
        // Canonical activation: a bound single-use code that exists only inside this transaction.
        const ac = await tx.activationCode.create({
          data: { codeHash: hashActivationCode(normalizeActivationCode(newBrowserToken())), codePrefix: "OZG-••••", courseId: link.courseId, maxUses: 1, expiresAt: new Date(Date.now() + CONFIRMATION_MS), createdById: issuer.id, notes: "OrderzHouse integration grant" },
        });
        await tx.integrationActivationGrant.update({ where: { id: body.grantId }, data: { activationCodeId: ac.id } });
        enrollment = (await redeemActivationCodeInTx(tx, { activationCodeId: ac.id, studentId, courseId: link.courseId, viaIntegrationGrant: true })).enrollment;
        outcome = "REDEEMED";
      }
      const former = await formerLinkEnd(tx, studentId, link.courseId);
      const cutoff = former && (!enrollment.evidenceValidFrom || former > enrollment.evidenceValidFrom) ? former : enrollment.evidenceValidFrom;
      await tx.enrollment.update({ where: { id: enrollment.id }, data: { qualificationPolicyVersion: link.policyVersion, evidenceValidFrom: cutoff } });
      await tx.integrationActivationGrant.update({ where: { id: body.grantId }, data: { state: IntegrationGrantState.CONSUMED, consumedAt: new Date(), outcome } });
      await tx.integrationLinkCandidate.update({ where: { id: candidate.id }, data: { state: IntegrationCandidateState.CONFIRMED } });
      await tx.integrationOperation.create({ data: { operationId: body.operationId, kind: "CONFIRM", linkId: body.linkId, requestHash } });
      const confirmed = await tx.externalAccountLink.update({ where: { id: link.id }, data: { enrollmentId: enrollment.id, confirmationOperationId: body.operationId } });
      const { change } = await recordSnapshotInTx(tx, confirmed);
      return { state: await presentLink(tx, confirmed, config), linkRefId: link.id, outcome, change };
    }, TX);
  } catch (e) {
    if (isUniqueViolation(e, "activeStudentKey")) throw new AppError("STUDENT_ALREADY_LINKED", "This student already has an active link.", 409);
    if (isUniqueViolation(e, "activeSubjectKey")) throw new AppError("SUBJECT_ALREADY_LINKED", "This subject already has an active link.", 409);
    if (isUniqueViolation(e)) throw new AppError("TEMPORARILY_UNAVAILABLE", "Concurrent request, retry.", 503);
    if (e instanceof AppError && e.code === "COURSE_UNAVAILABLE") throw new AppError("COURSE_NOT_READY", "The qualification track is not open.", 409);
    throw e;
  }
  if ("error" in done) throw done.error;
  if (done.linkRefId) {
    const { studentId, courseId } = done.state;
    await writeAuditLog({ actorId: studentId!, action: "ORDERZHOUSE_LINK_CONFIRMED", entityType: "ExternalAccountLink", entityId: done.linkRefId, metadata: { linkId: body.linkId, courseId, outcome: done.outcome, operationId: body.operationId } });
    if (done.change) await announceTransition(studentId!, courseId, done.change);
  }
  return done.state;
}

/* ═══════════════════════════ Ending a link ═══════════════════════════ */

/** Terminal. The final REVOKED snapshot is written in the same transaction, so it cannot be lost. */
async function endLinkInTx(tx: Tx, link: Link, reasonCode: string, endedBy: "ORDERZHOUSE" | "STUDYZHOUSE"): Promise<Link> {
  if (link.status === ExternalLinkStatus.ENDED) return link;
  await closeOpenGrants(tx, link.id, IntegrationGrantState.REVOKED);
  const ended = await tx.externalAccountLink.update({ where: { id: link.id }, data: { status: ExternalLinkStatus.ENDED, endedAt: new Date(), endReasonCode: reasonCode, endedBy, activeSubjectKey: null, activeStudentKey: null } });
  if (link.status === ExternalLinkStatus.ACTIVE) await recordSnapshotInTx(tx, ended);
  return ended;
}

export async function revokeLinkByPartner(body: OrderzhouseRevokeRequest): Promise<OrderzhouseLinkState> {
  const config = requireConfig();
  const requestHash = digestOperation(config.linkingSecret, operationFields(body));
  const r = await prisma.$transaction(async (tx) => {
    await lockLink(tx, body.linkId);
    const link = await findLink(tx, body.linkId);
    if (link.subjectId !== body.orderzSubjectId) throw new AppError("LINK_SUBJECT_MISMATCH", "This linkId belongs to another subject.", 409);
    if (await isRepeatedOperation(tx, body.operationId, "REVOKE", body.linkId, requestHash)) return { state: await presentLink(tx, link, config), ended: false, id: link.id };
    const ended = await endLinkInTx(tx, link, body.reasonCode, "ORDERZHOUSE");
    await tx.integrationOperation.create({ data: { operationId: body.operationId, kind: "REVOKE", linkId: body.linkId, requestHash } });
    return { state: await presentLink(tx, ended, config), ended: link.status !== ExternalLinkStatus.ENDED, id: link.id };
  }, TX);
  if (r.ended) await writeAuditLog({ action: "ORDERZHOUSE_LINK_ENDED", entityType: "ExternalAccountLink", entityId: r.id, severity: "WARNING", metadata: { linkId: body.linkId, reasonCode: body.reasonCode, by: "ORDERZHOUSE", operationId: body.operationId } });
  return r.state;
}

/** Audited support operation. The note stays in our audit log and is never sent to OrderzHouse. */
export async function endLinkAdmin(linkId: string, reasonCode: string, note: string, actorId: string, req: Request) {
  const r = await prisma.$transaction(async (tx) => {
    await lockLink(tx, linkId);
    const link = await findLink(tx, linkId);
    await endLinkInTx(tx, link, reasonCode, "STUDYZHOUSE");
    return { id: link.id, changed: link.status !== ExternalLinkStatus.ENDED };
  }, TX);
  if (r.changed) await writeAuditLog({ actorId, action: "ORDERZHOUSE_LINK_ENDED", entityType: "ExternalAccountLink", entityId: r.id, severity: "WARNING", metadata: { linkId, reasonCode, note, by: "STUDYZHOUSE" }, req });
  return { linkId, status: ExternalLinkStatus.ENDED };
}

/** Support view: links of one student or link, and the health of event delivery. No codes, tokens or scores. */
export async function supportOverview(query: string | null) {
  const enabled = !!orderzhouseConfig();
  const students = query ? await prisma.user.findMany({ where: { OR: [{ id: query }, { email: { equals: query, mode: "insensitive" } }] }, select: { id: true } }) : [];
  const links = await prisma.externalAccountLink.findMany({
    where: query ? { OR: [{ linkId: query.toLowerCase() }, { studentId: { in: students.map((s) => s.id) } }, { candidates: { some: { studentId: { in: students.map((s) => s.id) } } } }] } : {},
    orderBy: { createdAt: "desc" },
    take: 50,
    include: { events: { orderBy: { revision: "desc" }, take: 1, select: { revision: true, status: true, attempts: true, lastError: true, deliveredAt: true, payload: true } } },
  });
  const [people, courses, counts, oldest] = await Promise.all([
    prisma.user.findMany({ where: { id: { in: links.flatMap((l) => l.studentId ?? []) } }, select: { id: true, fullName: true, email: true } }),
    prisma.course.findMany({ where: { id: { in: links.map((l) => l.courseId) } }, select: { id: true, title: true } }),
    prisma.integrationQualificationEvent.groupBy({ by: ["status"], _count: { _all: true } }),
    prisma.integrationQualificationEvent.findFirst({ where: { status: { not: IntegrationDeliveryStatus.DELIVERED } }, orderBy: { createdAt: "asc" }, select: { createdAt: true } }),
  ]);
  return {
    enabled,
    delivery: { ...Object.fromEntries(Object.values(IntegrationDeliveryStatus).map((s) => [s, counts.find((c) => c.status === s)?._count._all ?? 0])), oldestUndeliveredAt: oldest?.createdAt ?? null },
    links: links.map((l) => ({
      linkId: l.linkId, status: l.status, policyVersion: l.policyVersion, createdAt: l.createdAt, confirmedAt: l.confirmedAt, endedAt: l.endedAt, endReasonCode: l.endReasonCode, endedBy: l.endedBy,
      student: people.find((p) => p.id === l.studentId) ?? null,
      courseTitle: courses.find((c) => c.id === l.courseId)?.title ?? null,
      lastEvent: l.events[0] ? { revision: l.events[0].revision, delivery: l.events[0].status, attempts: l.events[0].attempts, lastError: l.events[0].lastError, deliveredAt: l.events[0].deliveredAt, qualificationStatus: (l.events[0].payload as { qualificationStatus?: string }).qualificationStatus ?? null } : null,
    })),
  };
}

/* ═══════════════════════════ Snapshots ═══════════════════════════ */

type SnapshotState = Omit<OrderzhouseQualificationSnapshot, "eventId" | "revision" | "updatedAt">;

async function finalStatusOf(tx: Tx, link: Link & { studentId: string }, q: QualificationResult): Promise<SnapshotState["finalAssessmentStatus"]> {
  if (q.finalAssessment.passed) return "PASSED";
  if (q.configurationIssues.length) return "NOT_CONFIGURED";
  const final = await tx.assessment.findFirst({
    where: { courseId: link.courseId, scope: AssessmentScope.COURSE_FINAL, deliveryMode: AssessmentDeliveryMode.QUIZ, isEnabled: true },
    select: { maxAttempts: true, attempts: { where: { studentId: link.studentId }, orderBy: { attemptNumber: "asc" }, select: { status: true, startedAt: true, submittedAt: true, expiresAt: true } } },
  });
  if (!final || professionalLockReasonOf(q)) return "LOCKED";
  const now = Date.now();
  // An attempt whose time ran out is only marked when the student returns.
  const attempts = final.attempts.map((a) => (a.status === AssessmentAttemptStatus.IN_PROGRESS && a.expiresAt && a.expiresAt.getTime() <= now ? { ...a, status: AssessmentAttemptStatus.EXPIRED } : a));
  const rules = await professionalAttemptRules(link.studentId, link.courseId, tx);
  const current = countingAttempts(attempts, final.maxAttempts, rules);
  if (current.attempts.some((a) => a.status === AssessmentAttemptStatus.IN_PROGRESS)) return "IN_PROGRESS";
  if (current.retryAt) return "ATTEMPTS_EXHAUSTED";
  return attempts.some((a) => !rules?.since || a.startedAt > rules.since) ? "FAILED" : "AVAILABLE";
}

async function buildState(tx: Tx, link: Link & { studentId: string; enrollmentId: string }, q: QualificationResult, revoked: boolean, enrollmentLost: boolean): Promise<SnapshotState> {
  const required = q.tasks.filter((t) => t.isRequired);
  const passed = required.filter((t) => t.passed).length;
  const completed = Math.min(q.lessons.completed, q.lessons.total);
  const positive = passed > 0 || completed > 0 || q.finalAssessment.passed;
  const status = revoked ? "REVOKED" : q.status === "MANUAL_REVIEW_REQUIRED" ? "IN_PROGRESS" : q.status;
  return {
    schemaVersion: ORDERZHOUSE_CONTRACT_SCHEMA_VERSION,
    linkId: link.linkId,
    orderzSubjectId: link.subjectId,
    courseId: link.courseId,
    // The version this learner agreed to and is measured by, not the newest one.
    policyVersion: link.policyVersion,
    studentId: link.studentId,
    enrollmentId: link.enrollmentId,
    enrollmentStatus: enrollmentLost ? "REVOKED" : q.enrollment!.status,
    requiredLessons: q.lessons.total,
    completedRequiredLessons: completed,
    requiredTasks: required.length,
    passedRequiredTasks: passed,
    finalAssessmentStatus: await finalStatusOf(tx, link, q),
    qualificationStatus: status,
    evidenceType: positive ? "REAL_AUTOMATIC" : "NONE",
    qualifiedAt: status === "QUALIFIED" ? q.award!.qualifiedAt.toISOString() : null,
  };
}

/**
 * Record the current state as a new revision when (and only when) something changed. The row is at once the
 * versioned snapshot served by GET and the outbox entry of the event. Must run under the link lock.
 */
async function recordSnapshotInTx(tx: Tx, link: Link): Promise<{ payload: OrderzhouseQualificationSnapshot | null; change: Awaited<ReturnType<typeof settleQualificationInTx>>["change"] }> {
  const { studentId, enrollmentId, courseId } = link;
  const last = await tx.integrationQualificationEvent.findFirst({ where: { linkRefId: link.id, courseId }, orderBy: { revision: "desc" } });
  const lastPayload = (last?.payload as unknown as OrderzhouseQualificationSnapshot) ?? null;
  if (!studentId || !enrollmentId) return { payload: lastPayload, change: null };
  const ended = link.status === ExternalLinkStatus.ENDED;
  const { result: q, change } = await settleQualificationInTx(tx, studentId, courseId);
  // A published revocation stands until OrderzHouse acknowledged it; after the end of a link it stands forever.
  if (lastPayload?.qualificationStatus === "REVOKED" && (ended || last!.status !== IntegrationDeliveryStatus.DELIVERED)) return { payload: lastPayload, change };

  const user = await tx.user.findUnique({ where: { id: studentId }, select: { status: true } });
  // A different enrollment row is never adopted silently.
  const enrollmentLost = user?.status !== UserStatus.ACTIVE || q.enrollment?.id !== enrollmentId || !q.enrollment.valid;
  const revoked = ended || enrollmentLost;
  // Switching the track off is a course change, not a decision about this learner: keep the last known state.
  if (!revoked && lastPayload && !(q.policy?.enabled && q.policy.professionalTrack)) return { payload: lastPayload, change };

  const bound = { ...link, studentId, enrollmentId };
  let state = await buildState(tx, bound, q, revoked, enrollmentLost);
  if (lastPayload?.qualificationStatus === "QUALIFIED" && (state.qualificationStatus !== "QUALIFIED" || state.qualifiedAt !== lastPayload.qualifiedAt)) {
    // A qualification never fades into another state: its loss is announced first.
    state = { ...state, qualificationStatus: "REVOKED", qualifiedAt: null };
  }
  const stateHash = createHash("sha256").update(JSON.stringify(state)).digest("hex");
  if (last?.stateHash === stateHash) return { payload: lastPayload, change };
  const payload = orderzhouseQualificationSnapshotSchema.parse({ ...state, eventId: randomUUID(), revision: (last?.revision ?? 0) + 1, updatedAt: new Date().toISOString() });
  await tx.integrationQualificationEvent.create({ data: { eventId: payload.eventId, linkRefId: link.id, courseId, revision: payload.revision, stateHash, payload } });
  return { payload, change };
}

export async function refreshSnapshot(linkId: string): Promise<OrderzhouseQualificationSnapshot | null> {
  const r = await prisma.$transaction(async (tx) => {
    // Lock first, then read: a slower trigger can never overwrite a newer state with an older one.
    await lockLink(tx, linkId);
    const link = await findLink(tx, linkId);
    return { ...(await recordSnapshotInTx(tx, link)), link };
  }, TX);
  if (r.change && r.link.studentId) await announceTransition(r.link.studentId, r.link.courseId, r.change);
  return r.payload;
}

/** Authenticated status retrieval: recomputes first, so it is authoritative even if an event was never delivered. */
export async function getQualificationSnapshot(linkId: string, courseId: string): Promise<OrderzhouseQualificationSnapshot> {
  requireConfig();
  const link = await findLink(prisma, linkId);
  if (link.status === ExternalLinkStatus.PENDING) throw new AppError("LINK_NOT_CONFIRMED", "This link is not confirmed yet.", 409);
  const s = link.courseId === courseId ? await refreshSnapshot(linkId) : null;
  if (!s) throw new AppError("QUALIFICATION_NOT_FOUND", "No qualification is available for this link and course.", 404);
  return s;
}

async function onQualificationSync(courseId: string, studentIds: string[]): Promise<void> {
  if (!orderzhouseConfig()) return;
  const links = await prisma.externalAccountLink.findMany({ where: { status: ExternalLinkStatus.ACTIVE, courseId, studentId: { in: studentIds } }, select: { linkId: true } });
  for (const l of links) await refreshSnapshot(l.linkId);
}
setQualificationSyncListener(onQualificationSync);

/* ═══════════════════════════ Outbox delivery ═══════════════════════════ */

const WORKER_ID = `${hostname()}:${process.pid}`;
const MAX_DELIVERY_ATTEMPTS = 20;
const STALE_DELIVERY_LOCK_MS = 2 * 60_000;
const DELIVERY_TIMEOUT_MS = 10_000;
const HOUR_MS = 60 * 60_000;

type Outcome = { ok: true } | { ok: false; error: string; permanent: boolean; retryAfterMs?: number };

/** Only a well-formed acknowledgement of this very event counts; a 200 from a proxy page does not. */
async function sendEvent(config: OrderzhouseConfig, payload: OrderzhouseQualificationSnapshot, fetchImpl: typeof fetch): Promise<Outcome> {
  const body = JSON.stringify(payload);
  try {
    const res = await fetchImpl(config.baseUrl + ORDERZHOUSE_EVENTS_PATH, {
      method: "POST",
      headers: { "content-type": "application/json", ...signedHeaders(config.outbound, { method: "POST", path: ORDERZHOUSE_EVENTS_PATH, body }) },
      body,
      redirect: "error",
      signal: AbortSignal.timeout(DELIVERY_TIMEOUT_MS),
    });
    let json: unknown = null;
    try {
      json = JSON.parse(await res.text());
    } catch {
      /* handled below */
    }
    if (res.status === 200) {
      const ack = orderzhouseEventAckSchema.safeParse(json);
      return ack.success && ack.data.data.eventId === payload.eventId && ack.data.data.revision === payload.revision ? { ok: true } : { ok: false, error: "INVALID_ACKNOWLEDGEMENT", permanent: false };
    }
    const parsed = orderzhouseErrorSchema.safeParse(json);
    const code = parsed.success ? parsed.data.error.code : `HTTP_${res.status}`;
    if (res.status === 408 || res.status === 429 || res.status >= 500 || code === "LINK_NOT_CONFIRMED") {
      const h = Number(res.headers.get("retry-after"));
      return { ok: false, error: code, permanent: false, retryAfterMs: Number.isFinite(h) && h > 0 ? Math.min(h * 1000, HOUR_MS) : undefined };
    }
    if (code === "INTEGRATION_DISABLED") return { ok: false, error: code, permanent: false, retryAfterMs: HOUR_MS };
    return { ok: false, error: `REJECTED:${code}`, permanent: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.name : "NETWORK_ERROR", permanent: false };
  }
}

/**
 * Deliver due events, in revision order per link. Safe with several API replicas (SKIP LOCKED); at-least-once,
 * the receiver deduplicates by eventId.
 */
export async function deliverDueEvents(max = 10, fetchImpl: typeof fetch = fetch): Promise<{ delivered: number; failed: number }> {
  const config = orderzhouseConfig();
  const out = { delivered: 0, failed: 0 };
  if (!config) return out;
  for (let i = 0; i < max; i++) {
    const [row] = await prisma.$queryRaw<{ id: string; linkRefId: string; payload: OrderzhouseQualificationSnapshot; attempts: number }[]>`
      UPDATE "IntegrationQualificationEvent" SET "lockedAt" = (now() AT TIME ZONE 'UTC'), "lockedBy" = ${WORKER_ID}, attempts = attempts + 1
      WHERE id = (
        SELECT e.id FROM "IntegrationQualificationEvent" e
        WHERE e.status = 'PENDING' AND e."nextAttemptAt" <= (now() AT TIME ZONE 'UTC')
          AND (e."lockedAt" IS NULL OR e."lockedAt" < (now() AT TIME ZONE 'UTC') - (${STALE_DELIVERY_LOCK_MS}::int * interval '1 millisecond'))
          AND NOT EXISTS (
            SELECT 1 FROM "IntegrationQualificationEvent" p
            WHERE p."linkRefId" = e."linkRefId" AND p."courseId" = e."courseId" AND p.revision < e.revision AND p.status = 'PENDING'
          )
        ORDER BY e."nextAttemptAt", e.revision
        FOR UPDATE SKIP LOCKED LIMIT 1
      )
      RETURNING id, "linkRefId", payload, attempts`;
    if (!row) break;
    const r = await sendEvent(config, row.payload, fetchImpl);
    const mine = { id: row.id, lockedBy: WORKER_ID, status: IntegrationDeliveryStatus.PENDING };
    if (r.ok) {
      await prisma.integrationQualificationEvent.updateMany({ where: mine, data: { status: IntegrationDeliveryStatus.DELIVERED, deliveredAt: new Date(), lockedAt: null, lockedBy: null, lastError: null } });
      out.delivered++;
      if (row.payload.qualificationStatus === "REVOKED") {
        // The barrier is lifted: publish whatever is true now.
        await refreshSnapshot(row.payload.linkId).catch((e) => console.error("[orderzhouse] refresh after revocation failed", e instanceof Error ? e.message : e));
      }
      continue;
    }
    const dead = r.permanent || row.attempts >= MAX_DELIVERY_ATTEMPTS;
    const backoff = Math.min(HOUR_MS, 30_000 * 2 ** (row.attempts - 1)) * (1 + Math.random() * 0.1);
    await prisma.integrationQualificationEvent.updateMany({
      where: mine,
      data: { status: dead ? IntegrationDeliveryStatus.DEAD : IntegrationDeliveryStatus.PENDING, nextAttemptAt: new Date(Date.now() + Math.max(backoff, r.retryAfterMs ?? 0)), lockedAt: null, lockedBy: null, lastError: r.error },
    });
    if (dead) console.error(`[orderzhouse] ALERT event delivery stopped: ${r.error}, link ${row.payload.linkId}, revision ${row.payload.revision}`);
    out.failed++;
  }
  return out;
}

/** Removes recoverable tokens and replay records that are no longer needed. */
export async function cleanupOrderzhouse(): Promise<void> {
  if (!orderzhouseConfig()) return;
  const now = new Date();
  await prisma.integrationNonce.deleteMany({ where: { expiresAt: { lt: now } } });
  await prisma.integrationActivationGrant.updateMany({ where: { tokenCipher: { not: null }, tokenExpiresAt: { lte: now } }, data: { tokenCipher: null } });
}

/**
 * Hourly reconciliation in bounded batches: re-derives every active link (covers suspended accounts, passed cooldowns
 * and changes without a hook) and revives the latest event of a link when its delivery was given up. Events that
 * OrderzHouse rejected as invalid are not resent, except a revocation, which must arrive.
 */
export async function reconcileOrderzhouse(batch = 200): Promise<void> {
  if (!orderzhouseConfig()) return;
  await cleanupOrderzhouse();
  let cursor: string | undefined;
  for (;;) {
    const links = await prisma.externalAccountLink.findMany({
      where: { confirmedAt: { not: null }, OR: [{ status: ExternalLinkStatus.ACTIVE }, { events: { some: { status: { not: IntegrationDeliveryStatus.DELIVERED } } } }] },
      orderBy: { id: "asc" },
      take: batch,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      select: { id: true, linkId: true },
    });
    for (const l of links) {
      try {
        await refreshSnapshot(l.linkId);
        const last = await prisma.integrationQualificationEvent.findFirst({ where: { linkRefId: l.id }, orderBy: { revision: "desc" } });
        const mandatory = (last?.payload as { qualificationStatus?: string } | undefined)?.qualificationStatus === "REVOKED";
        if (last?.status === IntegrationDeliveryStatus.DEAD && (mandatory || !last.lastError?.startsWith("REJECTED:"))) {
          await prisma.integrationQualificationEvent.update({ where: { id: last.id }, data: { status: IntegrationDeliveryStatus.PENDING, attempts: 0, nextAttemptAt: new Date() } });
        }
      } catch (e) {
        console.error("[orderzhouse] reconcile failed for one link", e instanceof Error ? e.message : e);
      }
    }
    if (links.length < batch) return;
    cursor = links.at(-1)!.id;
  }
}
