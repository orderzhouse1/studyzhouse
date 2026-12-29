import { randomUUID } from "node:crypto";

import { ORDERZHOUSE_EVENTS_PATH, orderzhouseQualificationSnapshotSchema } from "@studyhouse/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { signRequest } from "../lib/integrationSignature.js";
import { hasIntegrationTestDatabase } from "../test/integrationEnv.js";
import { OUT, startPeer } from "../test/orderzhousePeer.js";
import { aiResult, fixtureProvider, ORIGIN } from "../test/professionalFixture.js";

const suite = hasIntegrationTestDatabase() ? describe : describe.skip;
suite("OrderzHouse snapshots, revocation and delivery (real HTTP)", () => {
  let t: Awaited<ReturnType<typeof startPeer>>;
  const base = "/api/v1";
  type Linked = Awaited<ReturnType<typeof t.linked>>;
  const removeEnrollment = (l: Linked) => t.w.adminAgent.delete(`${base}/admin/students/${l.s.id}/enrollments/${l.s.enrollmentId}`).set("Origin", ORIGIN);
  const restoreEnrollment = (l: Linked) => t.w.adminAgent.post(`${base}/admin/students/${l.s.id}/enrollments`).set("Origin", ORIGIN).send({ courseId: l.c.id });
  beforeAll(async () => {
    t = await startPeer();
  });
  beforeEach(async () => {
    await t.prisma.integrationQualificationEvent.updateMany({ where: { status: "PENDING" }, data: { status: "DELIVERED" } });
  });
  afterAll(async () => t?.prisma.$disconnect());

  it("reports the whole path in order, signed, without personal data; GET equals the last event", async () => {
    const { c, s, b } = await t.linked("path");
    await t.w.qualify(s, c);
    const rec = t.receiver();
    await t.drain(rec.f);
    const evs = rec.got.map((g) => orderzhouseQualificationSnapshotSchema.parse(JSON.parse(g.body)));
    expect(evs.map((e) => e.revision)).toEqual(evs.map((_, i) => i + 1));
    expect(new Set(evs.map((e) => e.eventId)).size).toBe(evs.length);
    expect(evs.some((e) => e.finalAssessmentStatus === "AVAILABLE")).toBe(true);
    const last = evs.at(-1)!;
    expect(last).toMatchObject({ qualificationStatus: "QUALIFIED", evidenceType: "REAL_AUTOMATIC", finalAssessmentStatus: "PASSED", enrollmentStatus: "COMPLETED", completedRequiredLessons: 2, passedRequiredTasks: 1, policyVersion: 1 });
    expect(new Date(last.qualifiedAt!) <= new Date(last.updatedAt)).toBe(true);
    const g = rec.got.at(-1)!;
    expect(g.url).toBe(`https://orderzhouse.invalid${ORDERZHOUSE_EVENTS_PATH}`);
    expect(signRequest(OUT.secret, { method: "POST", path: ORDERZHOUSE_EVENTS_PATH, timestamp: g.headers["x-integration-timestamp"]!, nonce: g.headers["x-integration-nonce"]!, body: g.body })).toBe(g.headers["x-integration-signature"]);
    expect(await t.snapshot(b.linkId, c.id)).toEqual(last);
    expect(await t.snapshot(b.linkId, c.id)).toEqual(last); // polling creates no revision
    const all = rec.got.map((x) => x.body).join();
    for (const secret of [s.email, "path-", "Task 0", "score"]) expect(all).not.toContain(secret);
  });

  it("mock, human and manually marked work is never reported as progress", async () => {
    const { c, s, b } = await t.linked("fake");
    await t.w.submit(s, c.assignments[0]!.id, fixtureProvider(() => aiResult(95), true));
    await t.prisma.lessonProgress.create({ data: { enrollmentId: s.enrollmentId, studentId: s.id, courseId: c.id, lessonId: c.lessons[0]!.id, isCompleted: true, adminCompleted: true } });
    process.env.QUALIFICATION_ALLOW_MOCK_EVIDENCE = "true";
    try {
      expect(await t.snapshot(b.linkId, c.id)).toMatchObject({ passedRequiredTasks: 0, completedRequiredLessons: 0, evidenceType: "NONE" });
    } finally {
      delete process.env.QUALIFICATION_ALLOW_MOCK_EVIDENCE;
    }
  });

  it("revocation barrier: REVOKED stands until acknowledged, then only new evidence qualifies again", async () => {
    const l = await t.linked("barrier");
    await t.w.qualify(l.s, l.c);
    await t.drain();
    const first = await t.snapshot(l.b.linkId, l.c.id);
    expect(first.qualificationStatus).toBe("QUALIFIED");
    expect((await removeEnrollment(l)).status).toBe(200);
    const revoked = (await t.events(l.b.linkId)).at(-1)!; // written without any GET
    expect(revoked.payload).toMatchObject({ qualificationStatus: "REVOKED", enrollmentStatus: "REVOKED", qualifiedAt: null });
    expect((await restoreEnrollment(l)).status).toBe(200);
    await t.w.qualify(l.s, l.c); // a complete new cycle while OrderzHouse is unreachable
    expect(await t.snapshot(l.b.linkId, l.c.id)).toEqual(revoked.payload);
    await t.drain();
    const again = await t.snapshot(l.b.linkId, l.c.id);
    expect(again).toMatchObject({ qualificationStatus: "QUALIFIED", enrollmentId: first.enrollmentId });
    expect(again.revision).toBeGreaterThan(revoked.revision);
    expect(new Date(again.qualifiedAt!) > new Date(revoked.createdAt)).toBe(true);
  });

  it("re-enrollment alone does not bring a qualification back", async () => {
    const l = await t.linked("reenroll");
    await t.w.qualify(l.s, l.c);
    await t.drain();
    await removeEnrollment(l);
    await restoreEnrollment(l);
    await t.drain();
    expect(await t.snapshot(l.b.linkId, l.c.id)).toMatchObject({ enrollmentStatus: "ACTIVE", qualificationStatus: "NOT_STARTED", completedRequiredLessons: 0, passedRequiredTasks: 0, evidenceType: "NONE", finalAssessmentStatus: "LOCKED" });
  });

  it("a suspended account is REVOKED", async () => {
    const l = await t.linked("suspend");
    await t.w.qualify(l.s, l.c);
    await t.drain();
    await t.prisma.user.update({ where: { id: l.s.id }, data: { status: "SUSPENDED" } });
    await t.oz.reconcileOrderzhouse();
    expect((await t.events(l.b.linkId)).at(-1)!.payload).toMatchObject({ qualificationStatus: "REVOKED", enrollmentStatus: "REVOKED" });
  });

  it("restoring a suspended account brings valid evidence back, but never a cancelled enrollment", async () => {
    const kept = await t.linked("restore-ok");
    const cancelled = await t.linked("restore-cancelled");
    const status = (id: string) => t.prisma.user.updateMany({ where: { id: { in: [kept.s.id, cancelled.s.id] } }, data: { status: id as "ACTIVE" } });
    for (const l of [kept, cancelled]) await t.w.qualify(l.s, l.c);
    await t.drain();
    await status("SUSPENDED");
    await t.oz.reconcileOrderzhouse();
    await t.drain();
    for (const l of [kept, cancelled]) expect((await t.snapshot(l.b.linkId, l.c.id)).qualificationStatus).toBe("REVOKED");
    await t.prisma.enrollment.update({ where: { id: cancelled.s.enrollmentId }, data: { status: "REVOKED" } });
    await status("ACTIVE");
    await t.oz.reconcileOrderzhouse();
    await t.drain();
    expect((await t.snapshot(kept.b.linkId, kept.c.id)).qualificationStatus).toBe("QUALIFIED");
    expect((await t.snapshot(cancelled.b.linkId, cancelled.c.id)).qualificationStatus).toBe("REVOKED");
    await t.prisma.enrollment.update({ where: { id: cancelled.s.enrollmentId }, data: { status: "ACTIVE" } });
    await t.oz.reconcileOrderzhouse();
    await t.drain();
    expect((await t.snapshot(cancelled.b.linkId, cancelled.c.id)).qualificationStatus).toBe("NOT_STARTED");
  });

  it("a published professional track is not listed, shown or sold publicly, and ordinary courses still are", async () => {
    const l = await t.linked("hidden");
    const ordinary = await t.w.course({ professional: false, policy: null });
    await t.prisma.course.updateMany({ where: { id: { in: [l.c.id, ordinary.id] } }, data: { pricingType: "PAID", price: 70 } });
    const { default: request } = await import("supertest");
    const page = async (slug: string) => (await request(t.app).get(`${base}/courses/${slug}`)).status;
    expect([await page(l.c.slug), await page(ordinary.slug)]).toEqual([404, 200]);
    const { publicCourseWhere } = await import("../lib/courseVisibility.js");
    const listed = (await t.prisma.course.findMany({ where: { AND: [publicCourseWhere(), { id: { in: [l.c.id, ordinary.id] } }] }, select: { id: true } })).map((c) => c.id);
    expect(listed).toEqual([ordinary.id]);
    const buyer = await t.w.student("buyer");
    const buy = await buyer.agent.post(`${base}/student/payment-requests`).set("Origin", ORIGIN).send({ courseId: l.c.id });
    expect(buy.status).toBeGreaterThanOrEqual(400);
    expect(await t.prisma.paymentRequest.count({ where: { courseId: l.c.id } })).toBe(0);
    expect((await l.s.agent.get(`${base}/student/courses/${l.c.slug}/learn`)).status).toBe(200); // the linked learner, without paying
  });

  it.each(["ORDERZHOUSE", "STUDYZHOUSE"])("link ended by %s: terminal REVOKED, retried until delivered, nothing afterwards", async (by) => {
    const l = await t.linked(`end-${by.toLowerCase()}`);
    await t.w.qualify(l.s, l.c);
    if (by === "ORDERZHOUSE") expect((await t.revoke(l.b)).body.data).toMatchObject({ linkStatus: "ENDED", studentId: l.s.id, enrollmentId: l.s.enrollmentId, continueUrl: null });
    else {
      const send = (body: object) => t.w.adminAgent.post(`${base}/super-admin/orderzhouse/links/${l.b.linkId}/end`).set("Origin", ORIGIN).send(body);
      expect((await send({ reasonCode: "WRONG_ACCOUNT" })).status).toBe(400); // a note is mandatory
      expect((await send({ reasonCode: "WRONG_ACCOUNT", note: "ملاحظة داخلية خاصة" })).status).toBe(200);
      expect(JSON.stringify((await t.events(l.b.linkId)).at(-1)!.payload)).not.toContain("ملاحظة");
    }
    const last = await t.snapshot(l.b.linkId, l.c.id);
    expect(last).toMatchObject({ qualificationStatus: "REVOKED", enrollmentStatus: "COMPLETED", qualifiedAt: null }); // the course itself stays theirs
    // Lost terminal event: given up, then revived by reconciliation although the link has ended.
    await t.prisma.integrationQualificationEvent.updateMany({ where: { link: { linkId: l.b.linkId } }, data: { status: "DELIVERED" } });
    await t.prisma.integrationQualificationEvent.update({ where: { eventId: last.eventId }, data: { status: "DEAD", attempts: 20, lastError: "REJECTED:LINK_NOT_FOUND" } });
    await t.oz.reconcileOrderzhouse();
    const rec = t.receiver();
    await t.drain(rec.f);
    expect(rec.got.map((g) => JSON.parse(g.body)).filter((e) => e.linkId === l.b.linkId)).toEqual([last]);
    await t.oz.reconcileOrderzhouse();
    expect(await t.snapshot(l.b.linkId, l.c.id)).toEqual(last);
  });

  it("a qualification never moves to another OrderzHouse account through relinking", async () => {
    const l = await t.linked("transfer");
    await t.w.qualify(l.s, l.c);
    await t.revoke(l.b);
    const other = t.grantBody(l.c.id);
    expect((await t.linkUp(l.s, other)).status).toBe(200);
    expect(await t.snapshot(other.linkId, l.c.id)).toMatchObject({ qualificationStatus: "NOT_STARTED", passedRequiredTasks: 0, completedRequiredLessons: 0, evidenceType: "NONE" });
    await t.revoke(other);
    const back = t.grantBody(l.c.id, { orderzSubjectId: l.b.orderzSubjectId });
    expect((await t.linkUp(l.s, back)).status).toBe(200);
    expect((await t.snapshot(back.linkId, l.c.id)).qualificationStatus).toBe("NOT_STARTED");
  });

  it("policy pinning: a new version changes neither an earned qualification nor a learner in progress", async () => {
    const l = await t.linked("pin-done");
    const s2 = await t.w.student("pin-progress");
    const b2 = t.grantBody(l.c.id);
    await t.linkUp(s2, b2);
    await t.w.qualify(l.s, l.c);
    const before = await t.snapshot(l.b.linkId, l.c.id);
    await t.prisma.practicalAssignment.update({ where: { id: l.c.assignments[0]!.id }, data: { passThreshold: 95 } });
    await t.prisma.lesson.create({ data: { courseId: l.c.id, sectionId: l.c.lessons[0]!.sectionId, title: "new", status: "PUBLISHED", sortOrder: 9, isRequired: true, youtubeVideoId: "newvideo001", durationSeconds: 60 } });
    expect(await t.w.approve(l.c.id)).toBe(2);
    await t.oz.reconcileOrderzhouse();
    expect(await t.snapshot(l.b.linkId, l.c.id)).toEqual(before);
    await t.w.qualify(s2, l.c); // two lessons and more than 80, as agreed
    expect(await t.snapshot(b2.linkId, l.c.id)).toMatchObject({ policyVersion: 1, requiredLessons: 2, qualificationStatus: "QUALIFIED" });
    expect((await t.grant(t.grantBody(l.c.id))).body.error.code).toBe("COURSE_POLICY_NOT_ACCEPTED");
    const s3 = await t.w.student("pin-new");
    const b3 = t.grantBody(l.c.id, { policyVersion: 2 });
    expect((await t.linkUp(s3, b3)).status).toBe(200);
    expect(await t.snapshot(b3.linkId, l.c.id)).toMatchObject({ policyVersion: 2, requiredLessons: 3 });
  });

  it("delivery: only a valid acknowledgement counts; failures back off, stop with an alert and are revived", async () => {
    const { b } = await t.linked("delivery");
    const latest = async () => (await t.events(b.linkId)).at(-1)!;
    const due = (extra = {}) => t.prisma.integrationQualificationEvent.updateMany({ where: { link: { linkId: b.linkId } }, data: { status: "PENDING", nextAttemptAt: new Date(0), ...extra } });
    const err = (status: number, code: string, headers = {}) => Response.json({ success: false, error: { code, message: "x" } }, { status, headers });
    const attempt = async (r: Response | Error) => {
      await due();
      expect(await t.oz.deliverDueEvents(1, t.receiver(() => r).f)).toEqual({ delivered: 0, failed: 1 });
      return latest();
    };
    let e = await attempt(new TypeError("refused"));
    expect(e).toMatchObject({ status: "PENDING", attempts: 1, lastError: "TypeError", lockedAt: null });
    expect(e.nextAttemptAt.getTime()).toBeGreaterThan(Date.now() + 20_000);
    expect((await t.oz.deliverDueEvents(1, t.receiver().f)).delivered).toBe(0); // not due yet
    expect((await attempt(new Response("<html>ok</html>", { status: 200 }))).lastError).toBe("INVALID_ACKNOWLEDGEMENT");
    expect((await attempt(Response.json({ success: true, data: { outcome: "APPLIED", eventId: randomUUID(), revision: 1 } }))).lastError).toBe("INVALID_ACKNOWLEDGEMENT");
    e = await attempt(err(429, "RATE_LIMITED", { "Retry-After": "1800" }));
    expect(e.nextAttemptAt.getTime()).toBeGreaterThan(Date.now() + 1_700_000);
    expect(await attempt(err(409, "LINK_NOT_CONFIRMED"))).toMatchObject({ status: "PENDING" });
    expect(await attempt(err(422, "INVALID_PAYLOAD"))).toMatchObject({ status: "DEAD", lastError: "REJECTED:INVALID_PAYLOAD" });
    await t.oz.reconcileOrderzhouse();
    expect((await latest()).status).toBe("DEAD"); // no hot loop for a rejected progress report
    await due({ attempts: 19 });
    await t.oz.deliverDueEvents(1, t.receiver(() => err(500, "TEMPORARILY_UNAVAILABLE")).f);
    expect((await latest()).status).toBe("DEAD");
    await t.oz.reconcileOrderzhouse();
    expect(await latest()).toMatchObject({ status: "PENDING", attempts: 0 });
    await t.drain();
    expect((await latest()).status).toBe("DELIVERED");
  });

  it("parallel workers send an event once; an abandoned lease is recovered; refreshes create one revision", async () => {
    const { c, s, b } = await t.linked("workers");
    const [e] = await t.events(b.linkId);
    const lease = (at: Date) => t.prisma.integrationQualificationEvent.update({ where: { id: e!.id }, data: { lockedAt: at, lockedBy: "crashed" } });
    const rec = t.receiver();
    await lease(new Date());
    await t.oz.deliverDueEvents(3, rec.f);
    expect(rec.got).toHaveLength(0);
    await lease(new Date(Date.now() - 5 * 60_000));
    await Promise.all([1, 2, 3, 4].map(() => t.oz.deliverDueEvents(3, rec.f)));
    expect(rec.got).toHaveLength(1);
    await t.prisma.lessonProgress.create({ data: { enrollmentId: s.enrollmentId, studentId: s.id, courseId: c.id, lessonId: c.lessons[0]!.id, isCompleted: true, evidenceVerifiedAt: new Date() } });
    const r = await Promise.all(Array.from({ length: 12 }, () => t.oz.refreshSnapshot(b.linkId)));
    expect(new Set(r.map((x) => x!.revision))).toEqual(new Set([2]));
    const other = await t.w.course();
    expect((await t.status(b.linkId, other.id)).body.error.code).toBe("QUALIFICATION_NOT_FOUND");
  });

  it("support view shows links and delivery health without codes or tokens", async () => {
    const { s, b } = await t.linked("support");
    const r = await t.w.adminAgent.get(`${base}/super-admin/orderzhouse/links`).query({ q: s.email });
    expect(r.body.data.links).toMatchObject([{ linkId: b.linkId, status: "ACTIVE", student: { id: s.id }, lastEvent: { revision: 1 } }]);
    expect(JSON.stringify(r.body)).not.toMatch(/token|codeHash|OZG-/);
    expect((await s.agent.get(`${base}/super-admin/orderzhouse/links`)).status).toBe(403);
  });
});
