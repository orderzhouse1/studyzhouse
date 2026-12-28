import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import type { PrismaClient } from "@prisma/client";
import { API_VERSION, apiBasePath, orderzhouseGrantRequestSchema, orderzhouseGrantResponseSchema, orderzhouseQualificationSnapshotSchema, type OrderzhouseQualificationSnapshot } from "@studyhouse/shared";
import type { Express } from "express";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { signedHeaders, signRequest } from "../lib/integrationSignature.js";
import { applyIntegrationProcessEnv, ensureIntegrationDatabaseReady, hasIntegrationTestDatabase } from "../test/integrationEnv.js";
import { createWorld, ORIGIN } from "../test/professionalFixture.js";

const FIXTURES = path.resolve(import.meta.dirname, "../../../../docs/integrations/orderzhouse-v1/fixtures");
const fixture = (n: string) => JSON.parse(fs.readFileSync(path.join(FIXTURES, n), "utf8"));

describe("Contract fixtures", () => {
  it("match the schemas and the signature implementation", () => {
    expect(orderzhouseGrantRequestSchema.safeParse(fixture("activation-grant.request.json")).success).toBe(true);
    for (const f of ["activation-grant.response.json", "activation-grant.replayed-after-use.response.json"]) orderzhouseGrantResponseSchema.parse(fixture(f).data);
    const events = fs.readdirSync(FIXTURES).filter((f) => f.startsWith("event."));
    expect(events.length).toBe(6);
    for (const f of events) orderzhouseQualificationSnapshotSchema.parse(fixture(f));
    orderzhouseQualificationSnapshotSchema.parse(fixture("qualification.response.json").data);
    for (const v of fixture("signature-vectors.json").vectors) expect(signRequest(v.secret, { method: v.method, path: v.path, timestamp: v.timestamp, nonce: v.nonce, body: v.rawBody })).toBe(v.signature);
  });
  it("identifiers that look like an email are rejected", () => {
    expect(orderzhouseGrantRequestSchema.safeParse({ ...fixture("activation-grant.request.json"), orderzSubjectId: "person@example.com" }).success).toBe(false);
  });
});

const suite = hasIntegrationTestDatabase() ? describe : describe.skip;

suite("OrderzHouse integration V1 (TEST_DATABASE_URL)", () => {
  let app: Express;
  let prisma: PrismaClient;
  let w: Awaited<ReturnType<typeof createWorld>>;
  let oz: typeof import("../services/orderzhouseIntegration.service.js");
  const base = apiBasePath(API_VERSION);
  const P = "/integrations/orderzhouse/v1";
  const IN = { keyId: "oz-in-1", secret: "inbound-secret-for-tests-only-0000000001" };
  const OLD = { keyId: "oz-in-0", secret: "inbound-secret-for-tests-only-0000000000" };
  const OUT = { keyId: "sz-out-1", secret: "outbound-secret-for-tests-only-000000001" };
  const id = (p: string) => `${p}_${randomBytes(9).toString("hex")}`;

  const call = (method: "get" | "post", p: string, body?: unknown, o: { key?: typeof IN; headers?: Record<string, string>; idem?: string; now?: number; sentBody?: string } = {}) => {
    const raw = body === undefined ? "" : JSON.stringify(body);
    const r = request(app)[method](`${base}${p}`).set({ ...signedHeaders(o.key ?? IN, { method, path: p, body: raw }, o.now), ...o.headers });
    if (o.idem) r.set("Idempotency-Key", o.idem);
    return body === undefined ? r : r.set("Content-Type", "application/json").send(o.sentBody ?? raw);
  };
  const grantBody = (courseId: string, over: Record<string, string> = {}) => ({ linkId: id("lnk"), orderzSubjectId: id("ozs"), courseId, ...over });
  const grant = async (b: ReturnType<typeof grantBody>, idem = id("idem")) => call("post", `${P}/activation-grants`, b, { idem });
  const tokenOf = (r: request.Response) => (r.body.data.activationUrl as string).split("#token=")[1]!;
  type S = Awaited<ReturnType<typeof w.student>>;
  const confirm = (s: S, token: string) => s.agent.post(`${base}/student/orderzhouse/grants/confirm`).set("Origin", ORIGIN).send({ token, confirm: true });
  const status = (linkId: string, courseId: string) => call("get", `${P}/qualifications/${linkId}/${courseId}`);
  async function linked(name: string) {
    const c = await w.course({ tasks: 1 });
    const s = await w.student(name);
    const b = grantBody(c.id);
    const r = await confirm(s, tokenOf(await grant(b)));
    expect(r.status).toBe(200);
    s.enrollmentId = (await prisma.enrollment.findUniqueOrThrow({ where: { studentId_courseId: { studentId: s.id, courseId: c.id } } })).id;
    return { c, s, b };
  }
  /** Deterministic OrderzHouse receiver. */
  function receiver(reply: () => number | Error) {
    const got: { url: string; headers: Record<string, string>; body: string }[] = [];
    const f = (async (url: string, init: RequestInit) => {
      const a = reply();
      if (a instanceof Error) throw a;
      got.push({ url: String(url), headers: init.headers as Record<string, string>, body: init.body as string });
      return new Response(null, { status: a });
    }) as unknown as typeof fetch;
    return { f, got };
  }

  beforeAll(async () => {
    applyIntegrationProcessEnv();
    Object.assign(process.env, {
      PRACTICAL_AI_PROVIDER: "mock", PRACTICAL_SUBMISSION_HOURLY_LIMIT: "500", ORDERZHOUSE_INTEGRATION_ENABLED: "true", ORDERZHOUSE_BASE_URL: "http://orderzhouse.invalid",
      ORDERZHOUSE_INBOUND_KEY_ID: IN.keyId, ORDERZHOUSE_INBOUND_SECRET: IN.secret, ORDERZHOUSE_INBOUND_PREVIOUS_KEY_ID: OLD.keyId, ORDERZHOUSE_INBOUND_PREVIOUS_SECRET: OLD.secret,
      ORDERZHOUSE_OUTBOUND_KEY_ID: OUT.keyId, ORDERZHOUSE_OUTBOUND_SECRET: OUT.secret, ORDERZHOUSE_GRANT_ISSUER_USER_ID: "pending",
    });
    delete process.env.QUALIFICATION_ALLOW_MOCK_EVIDENCE;
    const env = await import("../config/env.js");
    env.resetEnvCache();
    app = (await import("../app.js")).createApp();
    prisma = (await import("../lib/prisma.js")).prisma;
    await ensureIntegrationDatabaseReady(prisma);
    oz = await import("../services/orderzhouseIntegration.service.js");
    w = await createWorld(app, prisma, base);
    process.env.ORDERZHOUSE_GRANT_ISSUER_USER_ID = w.admin.id;
  });
  beforeEach(async () => {
    await prisma.integrationQualificationEvent.updateMany({ where: { status: "PENDING" }, data: { status: "DELIVERED" } });
  });
  afterAll(async () => prisma?.$disconnect());

  describe("authentication", () => {
    it("does not exist while switched off, or when incompletely configured", async () => {
      const env = await import("../config/env.js");
      process.env.ORDERZHOUSE_INTEGRATION_ENABLED = "false";
      env.resetEnvCache();
      expect((await status("lnk_unknown00", "course_unknown")).status).toBe(404);
      process.env.ORDERZHOUSE_INTEGRATION_ENABLED = "true";
      env.resetEnvCache();
      const secret = process.env.ORDERZHOUSE_OUTBOUND_SECRET;
      process.env.ORDERZHOUSE_OUTBOUND_SECRET = IN.secret; // the two directions must not share a credential
      expect((await status("lnk_unknown00", "course_unknown")).body.error.code).toBe("NOT_FOUND");
      process.env.ORDERZHOUSE_OUTBOUND_SECRET = secret;
      expect((await status("lnk_unknown00", "course_unknown")).body.error.code).toBe("LINK_NOT_FOUND");
    });

    it("rejects missing, wrong, tampered, stale and replayed requests; accepts the previous key during rotation", async () => {
      const p = `${P}/qualifications/lnk_unknown00/course_unknown`;
      expect((await request(app).get(base + p)).status).toBe(401);
      expect((await call("get", p, undefined, { key: { ...IN, secret: OUT.secret } })).status).toBe(401);
      expect((await call("get", p, undefined, { key: OUT })).status).toBe(401);
      expect((await call("get", p, undefined, { now: Date.now() - 6 * 60_000 })).body.error.code).toBe("STALE_REQUEST");
      expect((await call("get", p, undefined, { key: OLD })).body.error.code).toBe("LINK_NOT_FOUND");
      expect((await request(app).get(`${base}${P}/qualifications/lnk_other0000/course_unknown`).set(signedHeaders(IN, { method: "GET", path: p, body: "" }))).status).toBe(401);
      const b = grantBody("course_unknown");
      expect((await call("post", `${P}/activation-grants`, b, { idem: id("idem"), sentBody: JSON.stringify({ ...b, courseId: "course_changed" }) })).status).toBe(401);
      const h = signedHeaders(IN, { method: "GET", path: p, body: "" });
      expect((await request(app).get(base + p).set(h)).status).toBe(404);
      expect((await request(app).get(base + p).set(h)).body.error.code).toBe("REPLAYED_REQUEST");
    });
  });

  describe("activation grants", () => {
    it("are issued only for a ready professional track", async () => {
      const ordinary = await w.course({ professional: false, policy: { professionalTrack: false } });
      const incomplete = await w.course({ final: null });
      expect((await grant(grantBody(ordinary.id))).body.error.code).toBe("COURSE_NOT_APPROVED");
      expect((await grant(grantBody("course_unknown"))).body.error.code).toBe("COURSE_NOT_APPROVED");
      expect((await grant(grantBody(incomplete.id))).body.error.code).toBe("COURSE_NOT_READY");
    });

    it("are idempotent, and store no usable token", async () => {
      const c = await w.course();
      const b = grantBody(c.id);
      const key = id("idem");
      expect((await call("post", `${P}/activation-grants`, b)).body.error.code).toBe("IDEMPOTENCY_KEY_REQUIRED");
      const all = await Promise.all([grant(b, key), grant(b, key), grant(b, key)]);
      expect(all.map((r) => r.status).sort()).toEqual([200, 200, 201]);
      expect(new Set(all.map((r) => r.body.data.activationUrl)).size).toBe(1);
      orderzhouseGrantResponseSchema.parse(all[0]!.body.data);
      expect((await grant({ ...b, courseId: (await w.course()).id }, key)).body.error.code).toBe("IDEMPOTENCY_CONFLICT");
      const code = await prisma.activationCode.findFirstOrThrow({ where: { integrationGrant: { idempotencyKey: key } } });
      expect(JSON.stringify(code)).not.toContain(tokenOf(all[0]!));
      expect(code).toMatchObject({ maxUses: 1, usedCount: 0 });
      expect(code.expiresAt!.getTime()).toBeLessThanOrEqual(Date.now() + 30 * 60_000);
    });

    it("a newer grant replaces the older one, and linkId is bound to one subject", async () => {
      const c = await w.course();
      const s = await w.student("newer");
      const b = grantBody(c.id);
      const first = await grant(b);
      const second = await grant(b);
      expect((await confirm(s, tokenOf(first))).body.error.code).toBe("INVALID_GRANT");
      expect((await grant({ ...b, orderzSubjectId: id("ozs") })).body.error.code).toBe("LINK_SUBJECT_MISMATCH");
      expect((await confirm(s, tokenOf(second))).status).toBe(200);
    });
  });

  describe("student confirmation", () => {
    it("requires a signed-in student and an explicit confirmation; preview consumes nothing", async () => {
      const c = await w.course();
      const s = await w.student("explicit");
      const b = { ...grantBody(c.id), subjectLabel: "م*** ا***" };
      const token = tokenOf(await grant(b));
      expect((await request(app).post(`${base}/student/orderzhouse/grants/confirm`).set("Origin", ORIGIN).send({ token, confirm: true })).status).toBe(401);
      expect((await w.adminAgent.post(`${base}/student/orderzhouse/grants/confirm`).set("Origin", ORIGIN).send({ token, confirm: true })).status).toBe(403);
      expect((await s.agent.post(`${base}/student/orderzhouse/grants/confirm`).set("Origin", ORIGIN).send({ token })).status).toBe(400);
      const pv = await s.agent.post(`${base}/student/orderzhouse/grants/preview`).set("Origin", ORIGIN).send({ token });
      expect(pv.body.data).toMatchObject({ orderzhouseAccount: "م*** ا***", studyzhouseAccount: { email: s.email }, alreadyLinked: false });
      expect((await status(b.linkId, c.id)).body.error.code).toBe("LINK_NOT_CONFIRMED");
      expect(await prisma.enrollment.count({ where: { studentId: s.id } })).toBe(0);
    });

    it("links, enrolls through the activation code once, and is safe to repeat", async () => {
      const c = await w.course();
      const s = await w.student("link");
      const other = await w.student("other");
      const b = grantBody(c.id);
      const token = tokenOf(await grant(b));
      // The ordinary redemption form cannot bypass the binding.
      expect((await other.agent.post(`${base}/student/activation-codes/redeem`).set("Origin", ORIGIN).send({ code: token })).status).toBe(400);
      const rs = await Promise.all([confirm(s, token), confirm(s, token), confirm(s, token)]);
      expect(rs.map((r) => r.status)).toEqual([200, 200, 200]);
      expect((await confirm(other, token)).body.error.code).toBe("GRANT_WRONG_STUDENT");
      expect(await prisma.codeRedemption.count({ where: { studentId: s.id } })).toBe(1);
      expect(await prisma.enrollment.findMany({ where: { courseId: c.id } })).toMatchObject([{ studentId: s.id, status: "ACTIVE", source: "ACTIVATION_CODE" }]);
      const snap = orderzhouseQualificationSnapshotSchema.parse((await status(b.linkId, c.id)).body.data);
      expect(snap).toMatchObject({ revision: 1, studentId: s.id, enrollmentStatus: "ACTIVE", requiredLessons: 2, requiredTasks: 2, qualificationStatus: "NOT_STARTED", finalAssessmentStatus: "LOCKED", evidenceType: "NONE", policyVersion: 1, qualifiedAt: null });
    });

    it("two students racing for one link: exactly one wins", async () => {
      const c = await w.course();
      const [a, z] = [await w.student("race-a"), await w.student("race-z")];
      const token = tokenOf(await grant(grantBody(c.id)));
      const rs = await Promise.all([confirm(a, token), confirm(z, token)]);
      expect(rs.map((r) => r.status).sort()).toEqual([200, 403]);
      expect(await prisma.enrollment.count({ where: { courseId: c.id } })).toBe(1);
    });

    it("one student cannot serve two OrderzHouse subjects, nor one subject two students", async () => {
      const { s, b } = await linked("one");
      const c2 = await w.course();
      expect((await confirm(s, tokenOf(await grant(grantBody(c2.id))))).body.error.code).toBe("STUDENT_ALREADY_LINKED");
      expect((await grant(grantBody(c2.id, { orderzSubjectId: b.orderzSubjectId }))).body.error.code).toBe("SUBJECT_ALREADY_LINKED");
    });

    it("existing progress is kept and no code is spent; a revoked enrollment is not silently restored", async () => {
      const c = await w.course({ tasks: 1 });
      const s = await w.student("existing", c);
      await w.qualify(s, c);
      const b = grantBody(c.id);
      expect((await confirm(s, tokenOf(await grant(b)))).body.data.outcome).toBe("ALREADY_ENROLLED");
      expect((await status(b.linkId, c.id)).body.data).toMatchObject({ qualificationStatus: "QUALIFIED", enrollmentStatus: "COMPLETED", evidenceType: "REAL_AUTOMATIC" });
      expect(await prisma.codeRedemption.count({ where: { studentId: s.id } })).toBe(0);

      const r = await w.student("revoked", c);
      await prisma.enrollment.update({ where: { id: r.enrollmentId }, data: { status: "REVOKED" } });
      expect((await confirm(r, tokenOf(await grant(grantBody(c.id))))).body.error.code).toBe("ENROLLMENT_REVOKED");
      expect(await prisma.externalAccountLink.count({ where: { studentId: r.id } })).toBe(0);
    });

    it("an expired grant is refused", async () => {
      const c = await w.course();
      const s = await w.student("expired");
      const g = await grant(grantBody(c.id));
      await prisma.integrationActivationGrant.update({ where: { id: g.body.data.grantId }, data: { expiresAt: new Date(Date.now() - 1000) } });
      expect((await confirm(s, tokenOf(g))).body.error.code).toBe("INVALID_GRANT");
    });
  });

  describe("snapshots, events and delivery", () => {
    it("reports the whole path with rising revisions, delivers signed events, and GET equals the last event", async () => {
      const { c, s, b } = await linked("path");
      await w.qualify(s, c);
      const rec = receiver(() => 200);
      while ((await oz.deliverDueEvents(20, rec.f)).delivered > 0);
      const evs = rec.got.map((g) => orderzhouseQualificationSnapshotSchema.parse(JSON.parse(g.body)));
      expect(evs.map((e) => e.revision)).toEqual(evs.map((_, i) => i + 1));
      expect(evs.at(-1)).toMatchObject({ qualificationStatus: "QUALIFIED", evidenceType: "REAL_AUTOMATIC", finalAssessmentStatus: "PASSED", enrollmentStatus: "COMPLETED", completedRequiredLessons: 2, passedRequiredTasks: 1 });
      expect(evs.at(-1)!.qualifiedAt).not.toBeNull();
      expect(evs.some((e) => e.finalAssessmentStatus === "AVAILABLE")).toBe(true);
      const g = rec.got.at(-1)!;
      expect(g.url).toBe("http://orderzhouse.invalid/integrations/studyzhouse/v1/qualification-events");
      const h = g.headers;
      expect(signRequest(OUT.secret, { method: "POST", path: "/integrations/studyzhouse/v1/qualification-events", timestamp: h["x-integration-timestamp"]!, nonce: h["x-integration-nonce"]!, body: g.body })).toBe(h["x-integration-signature"]);
      expect((await status(b.linkId, c.id)).body.data).toEqual(evs.at(-1));
      // Nothing personal leaves the platform.
      const all = rec.got.map((x) => x.body).join();
      for (const secret of [s.email, "path-", "studyzhouse-integration", "Task 0"]) expect(all).not.toContain(secret);
    });

    it("mock evidence is reported as MOCK and never as real", async () => {
      const { c, s, b } = await linked("mock");
      const { fixtureProvider, aiResult } = await import("../test/professionalFixture.js");
      await w.submit(s, c.assignments[0]!.id, fixtureProvider(() => aiResult(95), true));
      expect((await status(b.linkId, c.id)).body.data).toMatchObject({ passedRequiredTasks: 0, evidenceType: "NONE" });
      process.env.QUALIFICATION_ALLOW_MOCK_EVIDENCE = "true";
      try {
        expect((await status(b.linkId, c.id)).body.data).toMatchObject({ passedRequiredTasks: 1, evidenceType: "MOCK" });
      } finally {
        delete process.env.QUALIFICATION_ALLOW_MOCK_EVIDENCE;
      }
    });

    it("failed deliveries back off, give up, and are revived by reconciliation", async () => {
      const { c, b } = await linked("delivery");
      const latest = () => prisma.integrationQualificationEvent.findFirstOrThrow({ where: { courseId: c.id }, orderBy: { revision: "desc" } });
      const down = receiver(() => new TypeError("connect refused"));
      expect(await oz.deliverDueEvents(5, down.f)).toEqual({ delivered: 0, failed: 1 });
      let e = await latest();
      expect(e).toMatchObject({ status: "PENDING", attempts: 1, lastError: "TypeError", lockedAt: null });
      expect(e.nextAttemptAt.getTime()).toBeGreaterThan(Date.now() + 20_000);
      expect(await oz.deliverDueEvents(5, down.f)).toEqual({ delivered: 0, failed: 0 }); // not due yet
      await prisma.integrationQualificationEvent.update({ where: { id: e.id }, data: { attempts: 19, nextAttemptAt: new Date(0) } });
      await oz.deliverDueEvents(1, receiver(() => 500).f);
      expect((await latest()).status).toBe("DEAD");
      await oz.reconcileOrderzhouse();
      e = await latest();
      expect(e).toMatchObject({ status: "PENDING", attempts: 0 });
      const up = receiver(() => 202);
      await oz.deliverDueEvents(5, up.f);
      expect((await latest()).status).toBe("DELIVERED");
      expect(JSON.parse(up.got.at(-1)!.body).linkId).toBe(b.linkId);
    });

    it("parallel workers never deliver the same event twice; an abandoned lock is recovered", async () => {
      const { c } = await linked("workers");
      const rec = receiver(() => 200);
      const e = await prisma.integrationQualificationEvent.findFirstOrThrow({ where: { courseId: c.id } });
      await prisma.integrationQualificationEvent.update({ where: { id: e.id }, data: { lockedAt: new Date(), lockedBy: "crashed" } });
      await oz.deliverDueEvents(3, rec.f);
      expect(rec.got).toHaveLength(0);
      await prisma.integrationQualificationEvent.update({ where: { id: e.id }, data: { lockedAt: new Date(Date.now() - 5 * 60_000) } });
      await Promise.all([1, 2, 3, 4].map(() => oz.deliverDueEvents(3, rec.f)));
      expect(rec.got).toHaveLength(1);
    });

    it("revocation, suspension and the end of a link all report REVOKED", async () => {
      const read = async (l: string, c: string) => (await status(l, c)).body.data as OrderzhouseQualificationSnapshot;
      const a = await linked("revoke");
      await w.qualify(a.s, a.c);
      expect((await read(a.b.linkId, a.c.id)).qualificationStatus).toBe("QUALIFIED");
      await w.adminAgent.delete(`${base}/admin/students/${a.s.id}/enrollments/${a.s.enrollmentId}`).set("Origin", ORIGIN);
      const pushed = await prisma.integrationQualificationEvent.findFirstOrThrow({ where: { courseId: a.c.id }, orderBy: { revision: "desc" } });
      expect(pushed.payload).toMatchObject({ qualificationStatus: "REVOKED", enrollmentStatus: "REVOKED", qualifiedAt: null }); // event exists without any GET

      const b = await linked("suspend");
      await w.qualify(b.s, b.c);
      await prisma.user.update({ where: { id: b.s.id }, data: { status: "SUSPENDED" } });
      await oz.reconcileOrderzhouse();
      expect((await prisma.integrationQualificationEvent.findFirstOrThrow({ where: { courseId: b.c.id }, orderBy: { revision: "desc" } })).payload).toMatchObject({ qualificationStatus: "REVOKED" });

      const d = await linked("end");
      await w.qualify(d.s, d.c);
      const end = await w.adminAgent.post(`${base}/super-admin/orderzhouse/links/${d.b.linkId}/end`).set("Origin", ORIGIN).send({ reason: "ربط خاطئ" });
      expect(end.status).toBe(200);
      const last = await read(d.b.linkId, d.c.id);
      expect(last.qualificationStatus).toBe("REVOKED");
      await prisma.lessonProgress.updateMany({ where: { studentId: d.s.id }, data: { isCompleted: false } });
      expect(await read(d.b.linkId, d.c.id)).toEqual(last); // nothing further is shared
      expect((await grant(d.b)).body.error.code).toBe("LINK_ENDED");
    });

    it("concurrent refreshes create one revision; unrelated courses are never exposed", async () => {
      const { c, s, b } = await linked("concurrent");
      const link = await prisma.externalAccountLink.findUniqueOrThrow({ where: { linkId: b.linkId } });
      await prisma.lessonProgress.create({ data: { enrollmentId: s.enrollmentId, studentId: s.id, courseId: c.id, lessonId: c.lessons[0]!.id, isCompleted: true } });
      const r = await Promise.all(Array.from({ length: 12 }, () => oz.refreshSnapshot(link.id, c.id)));
      expect(new Set(r.map((x) => x!.revision))).toEqual(new Set([2]));
      const other = await w.course();
      await prisma.enrollment.create({ data: { studentId: s.id, courseId: other.id, source: "MANUAL_ADMIN", status: "ACTIVE" } });
      expect((await status(b.linkId, other.id)).body.error.code).toBe("QUALIFICATION_NOT_FOUND");
    });
  });
});
