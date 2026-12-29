import { randomUUID } from "node:crypto";

import type { PrismaClient } from "@prisma/client";
import { ORDERZHOUSE_INBOUND_PATH, orderzhouseGrantResponseSchema, orderzhouseLinkStateSchema, orderzhouseQualificationSnapshotSchema, type OrderzhouseLinkState } from "@studyhouse/shared";
import request from "supertest";

import { signedHeaders } from "../lib/integrationSignature.js";
import { applyIntegrationProcessEnv, ensureIntegrationDatabaseReady } from "./integrationEnv.js";
import { createWorld, ORIGIN } from "./professionalFixture.js";

export const P = ORDERZHOUSE_INBOUND_PATH;
export const IN = { keyId: "oh-in-1", secret: "a1".repeat(32) };
export const OLD = { keyId: "oh-in-0", secret: "b2".repeat(32) };
export const OUT = { keyId: "sh-out-1", secret: "c3".repeat(32) };
const base = "/api/v1";
type CallOpts = { key?: typeof IN; idem?: string | null; now?: number; sentBody?: string; signedPath?: string; headers?: Record<string, string> };

/** Local stand-in for OrderzHouse. This is NOT the OrderzHouse application: it proves our side only. */
export async function startPeer() {
  applyIntegrationProcessEnv();
  Object.assign(process.env, {
    PRACTICAL_AI_PROVIDER: "mock", PRACTICAL_SUBMISSION_HOURLY_LIMIT: "500", ORDERZHOUSE_INTEGRATION_ENABLED: "true", ORDERZHOUSE_ENVIRONMENT: "staging",
    ORDERZHOUSE_BASE_URL: "https://orderzhouse.invalid", ORDERZHOUSE_BROWSER_ORIGIN: "https://study.example.test",
    ORDERZHOUSE_INBOUND_KEY_ID: IN.keyId, ORDERZHOUSE_INBOUND_SECRET: IN.secret, ORDERZHOUSE_INBOUND_PREVIOUS_KEY_ID: OLD.keyId, ORDERZHOUSE_INBOUND_PREVIOUS_SECRET: OLD.secret,
    ORDERZHOUSE_OUTBOUND_KEY_ID: OUT.keyId, ORDERZHOUSE_OUTBOUND_SECRET: OUT.secret, ORDERZHOUSE_LINKING_SECRET: "d4".repeat(32), ORDERZHOUSE_GRANT_ISSUER_USER_ID: "pending",
  });
  delete process.env.QUALIFICATION_ALLOW_MOCK_EVIDENCE;
  const env = await import("../config/env.js");
  env.resetEnvCache();
  const app = (await import("../app.js")).createApp();
  const prisma: PrismaClient = (await import("../lib/prisma.js")).prisma;
  await ensureIntegrationDatabaseReady(prisma);
  const oz = await import("../services/orderzhouseIntegration.service.js");
  const w = await createWorld(app, prisma, base);
  process.env.ORDERZHOUSE_GRANT_ISSUER_USER_ID = w.admin.id;

  /** A signed HTTP request. `path` is the exact external path. */
  const call = (method: "get" | "post", path: string, body?: Record<string, unknown>, o: CallOpts = {}) => {
    const raw = body === undefined ? "" : JSON.stringify(body);
    const r = request(app)[method](path).set({ "X-Forwarded-Proto": "https", ...signedHeaders(o.key ?? IN, { method, path: o.signedPath ?? path, body: raw }, o.now), ...o.headers });
    const idem = o.idem === undefined ? (body?.operationId ?? body?.grantId) : o.idem;
    if (body !== undefined && idem) r.set("Idempotency-Key", String(idem));
    return body === undefined ? r : r.set("Content-Type", "application/json").send(o.sentBody ?? raw);
  };
  const grantBody = (courseId: string, over: Record<string, unknown> = {}) => ({
    schemaVersion: 1, linkId: randomUUID(), orderzSubjectId: randomUUID(), courseId, policyVersion: 1, grantId: randomUUID(),
    issuedAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 3_600_000).toISOString(), ...over,
  });
  type G = ReturnType<typeof grantBody>;
  const grant = (b: G) => call("post", `${P}/activation-grants`, b);
  const tokenOf = (r: request.Response) => (r.body.data.activationUrl as string).split("#token=")[1]!;
  type S = Awaited<ReturnType<typeof w.student>>;
  const ip = () => `10.${[1, 2, 3].map(() => Math.floor(Math.random() * 250)).join(".")}`;
  const consent = (s: S, token: string) => s.agent.post(`${base}/student/orderzhouse/grants/consent`).set("Origin", ORIGIN).set("X-Forwarded-For", ip()).send({ token, consent: true });
  const link = async (linkId: string): Promise<OrderzhouseLinkState> => orderzhouseLinkStateSchema.parse((await call("get", `${P}/links/${linkId}`)).body.data);
  const confirmBody = async (b: G, code: string, over: Record<string, unknown> = {}) => {
    const l = await link(b.linkId);
    const { issuedAt: _i, expiresAt: _e, ...ref } = b;
    return { ...ref, operationId: randomUUID(), candidateId: l.candidateId, studentId: l.studentId, confirmationCode: code, ...over };
  };
  const confirm = (body: Record<string, unknown>) => call("post", `${P}/links/${String(body.linkId)}/confirm`, body);
  const revoke = (b: G, over: Record<string, unknown> = {}) => {
    const body = { schemaVersion: 1, operationId: randomUUID(), linkId: b.linkId, orderzSubjectId: b.orderzSubjectId, reasonCode: "USER_REQUEST", ...over };
    return call("post", `${P}/links/${b.linkId}/revoke`, body);
  };
  const status = (linkId: string, courseId: string) => call("get", `${P}/qualifications/${linkId}/${courseId}`);
  const snapshot = async (linkId: string, courseId: string) => {
    const r = await status(linkId, courseId);
    if (r.status !== 200) throw new Error(`snapshot ${r.status} ${JSON.stringify(r.body)}`);
    return orderzhouseQualificationSnapshotSchema.parse(r.body.data);
  };
  /** The whole two-sided flow for one student. */
  async function linkUp(s: S, b: G) {
    const g = await grant(b);
    if (g.status !== 201) throw new Error(`grant ${JSON.stringify(g.body)}`);
    orderzhouseGrantResponseSchema.parse(g.body.data);
    const c = await consent(s, tokenOf(g));
    if (c.status !== 200) return c;
    return confirm(await confirmBody(b, c.body.data.confirmationCode));
  }
  async function linked(name: string, courseOpts: Parameters<typeof w.course>[0] = { tasks: 1 }) {
    const c = await w.course(courseOpts);
    const s = await w.student(name);
    const b = grantBody(c.id);
    const r = await linkUp(s, b);
    if (r.status !== 200) throw new Error(`linkUp ${JSON.stringify(r.body)}`);
    s.enrollmentId = r.body.data.enrollmentId;
    return { c, s, b };
  }
  /** Receiver that acknowledges like the contract says, or answers with whatever `reply` returns. */
  function receiver(reply: (body: { eventId: string; revision: number }) => Response | Error | null = () => null) {
    const got: { url: string; headers: Record<string, string>; body: string }[] = [];
    const f = (async (url: string, init: RequestInit) => {
      const p = JSON.parse(init.body as string);
      const a = reply(p);
      if (a instanceof Error) throw a;
      got.push({ url: String(url), headers: init.headers as Record<string, string>, body: init.body as string });
      return a ?? Response.json({ success: true, data: { outcome: "APPLIED", eventId: p.eventId, revision: p.revision } });
    }) as unknown as typeof fetch;
    return { f, got };
  }
  const drain = async (f: typeof fetch = receiver().f) => {
    while ((await oz.deliverDueEvents(20, f)).delivered > 0);
  };
  const events = (linkId: string) => prisma.integrationQualificationEvent.findMany({ where: { link: { linkId } }, orderBy: { revision: "asc" } });
  return { app, prisma, oz, w, env, call, grantBody, grant, tokenOf, consent, link, confirmBody, confirm, revoke, status, snapshot, linkUp, linked, receiver, drain, events };
}
