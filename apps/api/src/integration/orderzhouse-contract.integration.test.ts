import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import {
  orderzhouseConfirmRequestSchema, orderzhouseErrorSchema, orderzhouseEventAckSchema, orderzhouseGrantRequestSchema, orderzhouseGrantResponseSchema,
  orderzhouseLinkStateSchema, orderzhouseQualificationSnapshotSchema, orderzhouseRevokeRequestSchema,
} from "@studyhouse/shared";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { signedHeaders, signRequest } from "../lib/integrationSignature.js";
import { hasIntegrationTestDatabase } from "../test/integrationEnv.js";
import { IN, OLD, OUT, P, startPeer } from "../test/orderzhousePeer.js";

const DIR = path.resolve(import.meta.dirname, "../../../../docs/integrations/orderzhouse-v1/contract");
const json = (n: string) => JSON.parse(fs.readFileSync(path.join(DIR, "fixtures", n), "utf8"));

describe("Frozen contract package V1-U1", () => {
  it("is byte-for-byte the package received from the coordinator", () => {
    const lines = fs.readFileSync(path.join(DIR, "SHA256SUMS.txt"), "utf8").trim().split(/\r?\n/);
    expect(lines.length).toBeGreaterThan(25);
    for (const l of lines) {
      const [sum, file] = l.split(/\s+\*?/) as [string, string];
      expect(`${createHash("sha256").update(fs.readFileSync(path.join(DIR, file))).digest("hex")} ${file}`).toBe(`${sum} ${file}`);
    }
  });

  it("every signature vector matches in Node.js", () => {
    const { vectors } = json("signature-vectors.json");
    expect(vectors).toHaveLength(7);
    for (const v of vectors) {
      const body = Buffer.from(v.rawBody, "utf8");
      const sum = createHash("sha256").update(body).digest("hex");
      expect(sum).toBe(v.bodySha256);
      expect(["v1", v.method, v.externalPath, v.timestamp, v.nonce, sum].join("\n")).toBe(v.canonicalString);
      expect(signRequest(v.testOnlySecretUtf8, { method: v.method, path: v.externalPath, timestamp: v.timestamp, nonce: v.nonce, body })).toBe(v.signature);
    }
  });

  const SCHEMAS = {
    "grant-request": orderzhouseGrantRequestSchema, "grant-response": orderzhouseGrantResponseSchema, "link-state": orderzhouseLinkStateSchema,
    "confirm-request": orderzhouseConfirmRequestSchema, "revoke-request": orderzhouseRevokeRequestSchema, "qualification-snapshot": orderzhouseQualificationSnapshotSchema,
    error: orderzhouseErrorSchema,
  } as const;
  it("every fixture is accepted, and any unknown or missing field is rejected", () => {
    const index = json("fixture-index.json") as Record<string, { schema: string; wrapped: boolean }>;
    for (const [name, { schema, wrapped }] of Object.entries(index)) {
      const file = json(`${name}.json`);
      if (schema === "event-ack") {
        orderzhouseEventAckSchema.parse(file);
        continue;
      }
      const s = SCHEMAS[schema as keyof typeof SCHEMAS];
      const v = wrapped ? file.data : file;
      expect(s.safeParse(v).success, name).toBe(true);
      expect(s.safeParse({ ...v, extra: 1 }).success, name).toBe(false);
      for (const k of Object.keys(v)) expect(s.safeParse({ ...v, [k]: undefined }).success, `${name} without ${k}`).toBe(false);
    }
  });

  it("our schemas have the same fields and enums as the frozen JSON schemas", () => {
    type Node = { properties?: Record<string, { enum?: unknown[] }>; required?: string[] };
    for (const [name, zod] of Object.entries(SCHEMAS)) {
      if (name === "error") continue;
      const frozen = JSON.parse(fs.readFileSync(path.join(DIR, "schemas", `${name}.schema.json`), "utf8")) as Node;
      let inner = zod as unknown as { shape?: Record<string, { options?: unknown[] }>; innerType?: () => typeof inner };
      while (!inner.shape && inner.innerType) inner = inner.innerType();
      expect(Object.keys(inner.shape!).sort(), name).toEqual(Object.keys(frozen.properties!).sort());
      expect([...frozen.required!].sort(), name).toEqual(Object.keys(frozen.properties!).sort());
      for (const [k, p] of Object.entries(frozen.properties!)) if (p.enum && inner.shape![k]!.options) expect(inner.shape![k]!.options, `${name}.${k}`).toEqual(p.enum);
    }
  });

  it("rejected snapshots: everything detectable without local state fails our own validation", () => {
    const needsState = ["wrong-enrollment", "wrong-policy", "wrong-student", "wrong-subject"]; // decided by the receiver, OrderzHouse
    const all = json("rejected-snapshots.json") as { name: string; body: unknown }[];
    expect(all).toHaveLength(13);
    for (const r of all) expect(orderzhouseQualificationSnapshotSchema.safeParse(r.body).success, r.name).toBe(needsState.includes(r.name));
  });
});

/** What the HTTPS proxy in front of the API adds. */
const TLS = { "X-Forwarded-Proto": "https" };
const suite = hasIntegrationTestDatabase() ? describe : describe.skip;
suite("OrderzHouse endpoints: transport and authentication (real HTTP)", () => {
  let t: Awaited<ReturnType<typeof startPeer>>;
  const L = `${P}/links/${randomUUID()}`;
  beforeAll(async () => {
    t = await startPeer();
  });
  afterAll(async () => t?.prisma.$disconnect());

  it("does not exist while switched off or unsafely configured", async () => {
    const probe = async () => (await t.call("get", L)).body.error.code;
    expect(await probe()).toBe("LINK_NOT_FOUND");
    const withEnv = async (over: Record<string, string>) => {
      const old = Object.fromEntries(Object.keys(over).map((k) => [k, process.env[k]]));
      Object.assign(process.env, over);
      t.env.resetEnvCache();
      try {
        return await probe();
      } finally {
        Object.assign(process.env, old);
        t.env.resetEnvCache();
      }
    };
    for (const bad of [
      { ORDERZHOUSE_INTEGRATION_ENABLED: "false" },
      { ORDERZHOUSE_OUTBOUND_SECRET: IN.secret },
      { ORDERZHOUSE_LINKING_SECRET: process.env.ORDERZHOUSE_INBOUND_SECRET! },
      { ORDERZHOUSE_INBOUND_SECRET: "too-short" },
      { ORDERZHOUSE_BASE_URL: "http://orderzhouse.invalid" },
      { ORDERZHOUSE_BASE_URL: "https://orderzhouse.invalid/api" },
      { ORDERZHOUSE_BROWSER_ORIGIN: "http://study.example.test" },
    ] as Record<string, string>[]) expect(await withEnv(bad), Object.keys(bad)[0]).toBe("INTEGRATION_DISABLED");
  });

  it("rejects missing, wrong, tampered, stale and replayed requests; accepts the previous key during rotation", async () => {
    const code = async (r: PromiseLike<request.Response>) => {
      const x = await r;
      orderzhouseErrorSchema.parse(x.body);
      return `${x.status} ${x.body.error.code}`;
    };
    expect(await code(request(t.app).get(L).set(TLS))).toBe("401 INVALID_SIGNATURE");
    expect(await code(t.call("get", L, undefined, { key: { ...IN, secret: OUT.secret } }))).toBe("401 INVALID_SIGNATURE");
    expect(await code(t.call("get", L, undefined, { key: OUT }))).toBe("401 INVALID_SIGNATURE");
    expect(await code(t.call("get", L, undefined, { signedPath: L.replace("/api/v1", "") }))).toBe("401 INVALID_SIGNATURE"); // stripped prefix
    expect(await code(t.call("get", L, undefined, { now: Date.now() - 6 * 60_000 }))).toBe("401 STALE_REQUEST");
    expect(await code(t.call("get", L, undefined, { now: Date.now() + 6 * 60_000 }))).toBe("401 STALE_REQUEST");
    expect(await code(t.call("get", L, undefined, { key: OLD }))).toBe("404 LINK_NOT_FOUND");
    const b = t.grantBody("course_x");
    expect(await code(t.call("post", `${P}/activation-grants`, b, { sentBody: JSON.stringify({ ...b, courseId: "course_y" }) }))).toBe("401 INVALID_SIGNATURE");
    const h = signedHeaders(IN, { method: "GET", path: L, body: "" });
    expect(await code(request(t.app).get(L).set({ ...TLS, ...h }))).toBe("404 LINK_NOT_FOUND");
    expect(await code(request(t.app).get(L).set({ ...TLS, ...h }))).toBe("401 REPLAYED_REQUEST");
    // An invalid request must not burn the nonce of a valid one.
    const h2 = signedHeaders(IN, { method: "GET", path: L, body: "" });
    expect(await code(request(t.app).get(L).set({ ...TLS, ...h2, "x-integration-signature": `v1=${"0".repeat(64)}` }))).toBe("401 INVALID_SIGNATURE");
    expect(await code(request(t.app).get(L).set({ ...TLS, ...h2 }))).toBe("404 LINK_NOT_FOUND");
    expect(await t.prisma.externalAccountLink.count({ where: { linkId: b.linkId } })).toBe(0);
  });

  it("refuses plain HTTP outside a local environment", async () => {
    expect((await t.call("get", L, undefined, { headers: { "X-Forwarded-Proto": "http" } })).body.error.code).toBe("HTTPS_REQUIRED");
  });

  it("accepts one spelling of a path only, and no body on GET", async () => {
    for (const p of [`${L}/`, `${L}?x=1`, L.replace("links", "%6cinks"), L.replace("/links", "//links")]) expect((await t.call("get", p)).status, p).toBe(401);
    expect((await t.call("get", L.replace("orderzhouse/v1", "OrderzHouse/v1"))).status).not.toBe(200);
    const raw = "{}";
    expect((await request(t.app).get(L).set({ ...TLS, ...signedHeaders(IN, { method: "GET", path: L, body: raw }), "Content-Type": "application/json" }).send(raw)).body.error.code).toBe("VALIDATION_ERROR");
    expect((await t.call("get", `${P}/links/NOT-A-UUID`)).body.error.code).toBe("VALIDATION_ERROR");
    expect((await t.call("get", `${P}/unknown`)).status).toBe(404);
  });

  it("validates strictly after authentication, with stable error codes and no details", async () => {
    const url = `${P}/activation-grants`;
    const b = t.grantBody("course_unknown");
    const post = async (body: Record<string, unknown>, o = {}) => {
      const r = await t.call("post", url, body, o);
      expect(Object.keys(r.body.error).sort()).toEqual(["code", "message"]);
      return `${r.status} ${r.body.error.code}`;
    };
    expect(await post(b)).toBe("404 COURSE_NOT_APPROVED");
    expect(await post({ ...b, schemaVersion: 2 })).toBe("422 UNSUPPORTED_SCHEMA_VERSION");
    expect(await post({ ...b, schemaVersion: "1" })).toBe("422 UNSUPPORTED_SCHEMA_VERSION");
    expect(await post({ ...b, email: "x@example.test" })).toBe("400 VALIDATION_ERROR");
    expect(await post({ ...b, linkId: "11111111-1111-4111-8111-11111111111A" })).toBe("400 VALIDATION_ERROR");
    expect(await post(b, { idem: null })).toBe("400 IDEMPOTENCY_KEY_REQUIRED");
    expect(await post(b, { idem: randomUUID() })).toBe("400 VALIDATION_ERROR");
    expect(await post({ ...b, issuedAt: new Date(Date.now() - 10 * 60_000).toISOString() })).toBe("400 VALIDATION_ERROR");
    expect(await post({ ...b, expiresAt: new Date(Date.now() + 73 * 3_600_000).toISOString() })).toBe("400 VALIDATION_ERROR");
    const big = await t.call("post", url, { ...b, pad: "x".repeat(17_000) });
    expect(big.status).toBe(413);
    orderzhouseErrorSchema.parse(big.body);
    const bad = Buffer.from([0x7b, 0x22, 0xff, 0x22, 0x3a, 0x31, 0x7d]);
    const r = await request(t.app).post(url).set({ ...TLS, ...signedHeaders(IN, { method: "POST", path: url, body: bad }), "Content-Type": "application/json" }).serialize((x) => x).send(bad as never);
    expect(r.body.error.code).toBe("VALIDATION_ERROR");
  });
});
