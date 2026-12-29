import { randomUUID } from "node:crypto";

import { orderzhouseGrantResponseSchema, orderzhouseLinkStateSchema } from "@studyhouse/shared";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { hasIntegrationTestDatabase } from "../test/integrationEnv.js";
import { startPeer } from "../test/orderzhousePeer.js";
import { ORIGIN } from "../test/professionalFixture.js";

const suite = hasIntegrationTestDatabase() ? describe : describe.skip;
suite("OrderzHouse two-sided linking (real HTTP)", () => {
  let t: Awaited<ReturnType<typeof startPeer>>;
  const base = "/api/v1";
  const code = (r: request.Response) => r.body.error?.code as string | undefined;
  beforeAll(async () => {
    t = await startPeer();
  });
  afterAll(async () => t?.prisma.$disconnect());

  it("grants: only for the approved version of a ready professional track", async () => {
    const { w } = t;
    const ordinary = await w.course({ professional: false, policy: { professionalTrack: false } });
    expect(code(await t.grant(t.grantBody(ordinary.id)))).toBe("COURSE_NOT_APPROVED");
    expect(code(await t.grant(t.grantBody((await w.course({ final: null })).id)))).toBe("COURSE_NOT_READY");
    expect(code(await t.grant(t.grantBody((await w.course({ approve: false })).id)))).toBe("COURSE_NOT_READY"); // nobody approved it
    const c = await w.course();
    expect(code(await t.grant(t.grantBody(c.id, { policyVersion: 2 })))).toBe("COURSE_POLICY_NOT_ACCEPTED");
    await t.prisma.assessment.update({ where: { id: c.final!.id }, data: { passingScore: 90 } });
    expect(code(await t.grant(t.grantBody(c.id)))).toBe("COURSE_NOT_READY"); // edited after approval
    const draft = await w.course();
    await t.prisma.course.update({ where: { id: draft.id }, data: { status: "DRAFT" } });
    expect(code(await t.grant(t.grantBody(draft.id)))).toBe("COURSE_NOT_READY");
  });

  it("grants: 201 then 200 with the same link; changed body conflicts; nothing usable is stored", async () => {
    const c = await t.w.course();
    const b = t.grantBody(c.id);
    const all = await Promise.all([t.grant(b), t.grant(b), t.grant(b)]);
    expect(all.map((r) => r.status).sort()).toEqual([200, 200, 201]);
    expect(new Set(all.map((r) => r.body.data.activationUrl)).size).toBe(1);
    const g = orderzhouseGrantResponseSchema.parse(all[0]!.body.data);
    expect(g.activationUrl).toMatch(/^https:\/\/study\.example\.test\/integrations\/orderzhouse#token=/);
    expect(new Date(g.activationExpiresAt!).getTime()).toBeLessThanOrEqual(Date.now() + 30 * 60_000);
    expect(code(await t.grant({ ...b, courseId: (await t.w.course()).id }))).toBe("IDEMPOTENCY_CONFLICT");
    const row = await t.prisma.integrationActivationGrant.findUniqueOrThrow({ where: { id: b.grantId } });
    expect(JSON.stringify(row)).not.toContain(t.tokenOf(all[0]!).slice(4));
    expect(await t.prisma.activationCode.count({ where: { courseId: c.id } })).toBe(0);
    // A short grant also shortens the browser token.
    const short = await t.grant(t.grantBody(c.id, { expiresAt: new Date(Date.now() + 60_000).toISOString() }));
    expect(new Date(short.body.data.activationExpiresAt).getTime()).toBeLessThanOrEqual(Date.now() + 60_000);
  });

  it("consent: needs the signed-in student and explicit agreement, and creates a candidate only", async () => {
    const c = await t.w.course();
    const s = await t.w.student("consent");
    const b = t.grantBody(c.id);
    const g = await t.grant(b);
    const token = t.tokenOf(g);
    const post = (a: typeof s.agent, p: string, body: object) => a.post(`${base}/student/orderzhouse/grants/${p}`).set("Origin", ORIGIN).send(body);
    expect((await request(t.app).post(`${base}/student/orderzhouse/grants/consent`).set("Origin", ORIGIN).send({ token, consent: true })).status).toBe(401);
    expect((await post(t.w.adminAgent, "consent", { token, consent: true })).status).toBe(403);
    expect((await post(s.agent, "consent", { token })).status).toBe(400);
    expect((await post(s.agent, "preview", { token })).body.data).toMatchObject({ studyzhouseAccount: { email: s.email }, linkReference: b.linkId.slice(-8).toUpperCase(), alreadyEnrolled: false });
    expect((await t.link(b.linkId)).linkStatus).toBe("PENDING");

    const both = await Promise.all([t.consent(s, token), t.consent(s, token)]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 400]); // the token works once
    const shown = both.find((r) => r.status === 200)!.body.data.confirmationCode as string;
    expect(shown).toMatch(/^[A-Z0-9]{10}$/);
    const l = await t.link(b.linkId);
    expect(l).toMatchObject({ linkStatus: "AWAITING_OH_CONFIRMATION", studentId: s.id, enrollmentId: null, continueUrl: null });
    expect(JSON.stringify(l)).not.toContain(shown);
    expect(await t.prisma.enrollment.count({ where: { studentId: s.id } })).toBe(0);
    expect(await t.events(b.linkId)).toHaveLength(0);
    expect(code(await t.status(b.linkId, c.id))).toBe("LINK_NOT_CONFIRMED");
    expect((await t.grant(b)).body.data).toMatchObject({ grantStatus: "AWAITING_CONFIRMATION", activationUrl: null, activationExpiresAt: null });
    const audit = await t.prisma.auditLog.findMany({ where: { actorId: s.id } });
    expect(JSON.stringify([audit, await t.prisma.integrationLinkCandidate.findMany({ where: { studentId: s.id } })])).not.toContain(shown);
  });

  it("confirm: exactly one link, enrollment and redemption; a lost response is repeatable", async () => {
    const c = await t.w.course();
    const s = await t.w.student("confirm");
    const b = t.grantBody(c.id);
    const shown = (await t.consent(s, t.tokenOf(await t.grant(b)))).body.data.confirmationCode;
    const body = await t.confirmBody(b, shown);
    const rs = await Promise.all([t.confirm(body), t.confirm(body), t.confirm(body)]);
    expect(rs.map((r) => r.status)).toEqual([200, 200, 200]);
    const l = orderzhouseLinkStateSchema.parse(rs[0]!.body.data);
    for (const r of rs) expect(r.body.data).toEqual(l);
    expect(l).toMatchObject({ linkStatus: "ACTIVE", studentId: s.id, confirmationOperationId: body.operationId, candidateId: null, continueUrl: `https://study.example.test/learn/${c.slug}` });
    expect(await t.prisma.enrollment.findMany({ where: { courseId: c.id } })).toMatchObject([{ id: l.enrollmentId, studentId: s.id, status: "ACTIVE", source: "ACTIVATION_CODE", qualificationPolicyVersion: 1 }]);
    expect(await t.prisma.codeRedemption.count({ where: { studentId: s.id } })).toBe(1);
    expect(await t.snapshot(b.linkId, c.id)).toMatchObject({ revision: 1, studentId: s.id, enrollmentId: l.enrollmentId, requiredLessons: 2, requiredTasks: 2, qualificationStatus: "NOT_STARTED", finalAssessmentStatus: "LOCKED", evidenceType: "NONE", policyVersion: 1 });
    expect(code(await t.confirm({ ...body, confirmationCode: "AAAAAAAAAA" }))).toBe("IDEMPOTENCY_CONFLICT");
    expect(code(await t.confirm({ ...body, operationId: randomUUID() }))).toBe("SUBJECT_ALREADY_LINKED");
    expect((await t.grant(b)).body.data).toMatchObject({ grantStatus: "CONSUMED", linkStatus: "ACTIVE", activationUrl: null });
    expect(code(await t.grant({ ...b, grantId: randomUUID() }))).toBe("SUBJECT_ALREADY_LINKED"); // no new token for a linked learner
    // The internal activation code is not redeemable by anybody.
    const ac = await t.prisma.activationCode.findFirstOrThrow({ where: { courseId: c.id } });
    expect(ac).toMatchObject({ usedCount: 1, maxUses: 1 });
  });

  it("confirm: every bound value is checked, and five wrong codes cancel the candidate", async () => {
    const c = await t.w.course();
    const [s, other] = [await t.w.student("bound"), await t.w.student("bound-other")];
    const b = t.grantBody(c.id);
    expect(code(await t.confirm({ ...(await t.confirmBody(b, "AAAAAAAAAA", { candidateId: randomUUID(), studentId: s.id }).catch(() => ({ linkId: b.linkId }))) }))).toBe("VALIDATION_ERROR");
    const shown = (await t.consent(s, t.tokenOf(await t.grant(b)))).body.data.confirmationCode;
    const ok = await t.confirmBody(b, shown);
    const wrong = async (over: Record<string, unknown>) => code(await t.confirm({ ...ok, operationId: randomUUID(), ...over }));
    expect(await wrong({ orderzSubjectId: randomUUID() })).toBe("LINK_SUBJECT_MISMATCH");
    expect(await wrong({ studentId: other.id })).toBe("STUDENT_MISMATCH");
    expect(await wrong({ candidateId: randomUUID() })).toBe("CONFIRMATION_INVALID");
    expect(await wrong({ grantId: randomUUID() })).toBe("CONFIRMATION_INVALID");
    expect(await wrong({ policyVersion: 2 })).toBe("COURSE_POLICY_NOT_ACCEPTED");
    const bad = shown === "AAAAAAAAAA" ? "BBBBBBBBBB" : "AAAAAAAAAA";
    for (let i = 0; i < 4; i++) expect(await wrong({ confirmationCode: bad })).toBe("CONFIRMATION_INVALID");
    expect(await wrong({ confirmationCode: bad })).toBe("CANDIDATE_EXPIRED");
    expect(await wrong({})).toBe("CANDIDATE_EXPIRED"); // the right code comes too late
    expect(await t.link(b.linkId)).toMatchObject({ linkStatus: "PENDING", studentId: null });
    expect(await t.prisma.enrollment.count({ where: { courseId: c.id } })).toBe(0);
    // Recovery: a new grant on the same link.
    const again = { ...b, grantId: randomUUID() };
    expect((await t.linkUp(s, again)).status).toBe(200);
  });

  it("expired grants, tokens and candidates are refused; a newer grant replaces an older one", async () => {
    const c = await t.w.course();
    const s = await t.w.student("expiry");
    const past = new Date(Date.now() - 1000);
    const b = t.grantBody(c.id);
    const first = await t.grant(b);
    const b2 = { ...b, grantId: randomUUID() };
    const second = await t.grant(b2);
    expect(code(await t.consent(s, t.tokenOf(first)))).toBe("INVALID_GRANT");
    expect((await t.grant(b)).body.data).toMatchObject({ grantStatus: "SUPERSEDED", activationUrl: null });
    await t.prisma.integrationActivationGrant.update({ where: { id: b2.grantId }, data: { tokenExpiresAt: past } });
    expect(code(await t.consent(s, t.tokenOf(second)))).toBe("INVALID_GRANT");
    expect((await t.grant(b2)).body.data).toMatchObject({ grantStatus: "EXPIRED", activationUrl: null });
    expect((await t.prisma.integrationActivationGrant.findUniqueOrThrow({ where: { id: b2.grantId } })).tokenCipher).toBeNull();

    const b3 = { ...b, grantId: randomUUID() };
    const shown = (await t.consent(s, t.tokenOf(await t.grant(b3)))).body.data.confirmationCode;
    const body = await t.confirmBody(b3, shown);
    await t.prisma.integrationLinkCandidate.updateMany({ where: { grantId: b3.grantId }, data: { expiresAt: past } });
    expect(code(await t.confirm(body))).toBe("CANDIDATE_EXPIRED");
    expect((await t.link(b.linkId)).linkStatus).toBe("PENDING");
    expect(code(await t.grant({ ...b, grantId: randomUUID(), orderzSubjectId: randomUUID() }))).toBe("LINK_SUBJECT_MISMATCH");
  });

  it("one student and one subject have one active link, also when two confirmations race", async () => {
    const c = await t.w.course();
    const s = await t.w.student("race");
    const [a, z] = [t.grantBody(c.id), t.grantBody(c.id)];
    const bodies = [];
    for (const b of [a, z]) bodies.push(await t.confirmBody(b, (await t.consent(s, t.tokenOf(await t.grant(b)))).body.data.confirmationCode));
    const rs = await Promise.all(bodies.map((x) => t.confirm(x)));
    expect(rs.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(code(rs.find((r) => r.status === 409)!)).toBe("STUDENT_ALREADY_LINKED");
    expect(await t.prisma.enrollment.count({ where: { studentId: s.id } })).toBe(1);
    expect(code(await t.consent(s, t.tokenOf(await t.grant(t.grantBody(c.id)))))).toBe("STUDENT_ALREADY_LINKED");
    const winner = rs[0]!.status === 200 ? a : z;
    expect(code(await t.grant(t.grantBody(c.id, { orderzSubjectId: winner.orderzSubjectId })))).toBe("SUBJECT_ALREADY_LINKED");
  });

  it("an existing valid enrollment is reused; a revoked one is never restored", async () => {
    const c = await t.w.course({ tasks: 1 });
    const s = await t.w.student("existing", c);
    await t.w.finishLessons(s, c);
    const b = t.grantBody(c.id);
    expect((await t.linkUp(s, b)).body.data.enrollmentId).toBe(s.enrollmentId);
    expect(await t.prisma.codeRedemption.count({ where: { studentId: s.id } })).toBe(0);
    expect(await t.snapshot(b.linkId, c.id)).toMatchObject({ completedRequiredLessons: 2, enrollmentStatus: "ACTIVE", evidenceType: "REAL_AUTOMATIC" });

    const r = await t.w.student("revoked", c);
    await t.prisma.enrollment.update({ where: { id: r.enrollmentId }, data: { status: "REVOKED" } });
    expect(code(await t.linkUp(r, t.grantBody(c.id)))).toBe("ENROLLMENT_REVOKED");
    // Revoked between consent and confirmation.
    const m = await t.w.student("revoked-midway", c);
    const mb = t.grantBody(c.id);
    const body = await t.confirmBody(mb, (await t.consent(m, t.tokenOf(await t.grant(mb)))).body.data.confirmationCode);
    await t.prisma.enrollment.update({ where: { id: m.enrollmentId }, data: { status: "REVOKED" } });
    expect(code(await t.confirm(body))).toBe("ENROLLMENT_REVOKED");
    expect((await t.link(mb.linkId)).linkStatus).not.toBe("ACTIVE");
    expect((await t.prisma.enrollment.findUniqueOrThrow({ where: { id: m.enrollmentId } })).status).toBe("REVOKED");
  });

  it("revoke before anybody was bound just ends the link; ended links are never reused", async () => {
    const c = await t.w.course();
    const s = await t.w.student("early-end");
    const b = t.grantBody(c.id);
    const g = await t.grant(b);
    const op = randomUUID();
    const r = await t.revoke(b, { operationId: op });
    expect(orderzhouseLinkStateSchema.parse(r.body.data)).toMatchObject({ linkStatus: "ENDED", studentId: null });
    expect((await t.revoke(b, { operationId: op })).body.data).toEqual(r.body.data);
    expect(code(await t.revoke(b, { operationId: op, reasonCode: "SECURITY" }))).toBe("IDEMPOTENCY_CONFLICT");
    expect(code(await t.revoke(b, { orderzSubjectId: randomUUID() }))).toBe("LINK_SUBJECT_MISMATCH");
    expect((await t.revoke(b, { reasonCode: "BECAUSE" })).status).toBe(400);
    expect(await t.events(b.linkId)).toHaveLength(0);
    expect(code(await t.consent(s, t.tokenOf(g)))).toBe("INVALID_GRANT");
    expect(code(await t.grant({ ...b, grantId: randomUUID() }))).toBe("LINK_ENDED");
  });
});
