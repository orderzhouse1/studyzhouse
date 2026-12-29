/**
 * Independent check of the StudyzHouse side over real HTTPS. Shares no code with the application: the signature is
 * written again from the contract. It plays the OrderzHouse role with synthetic accounts.
 * It is NOT the OrderzHouse application and its result is not a cross-system acceptance.
 *
 * Environment: SH_ORIGIN, IN_KEY, IN_SECRET, OUT_KEY, OUT_SECRET, SEED (path of .seed-output),
 * and optionally RECEIVER_PORT, RECEIVER_CERT, RECEIVER_KEY to receive the events on this machine.
 */
import { createHash, createHmac, randomBytes, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import https from "node:https";

const E = process.env;
const seed = JSON.parse(readFileSync(E.SEED, "utf8"));
const P = "/api/v1/integrations/orderzhouse/v1";
const sign = (secret, method, path, ts, nonce, body) =>
  "v1=" + createHmac("sha256", secret).update(`v1\n${method}\n${path}\n${ts}\n${nonce}\n${createHash("sha256").update(body).digest("hex")}`).digest("hex");
const headers = (method, path, body, o = {}) => {
  const ts = String(Math.floor(Date.now() / 1000) + (o.skew ?? 0));
  const nonce = o.nonce ?? randomBytes(18).toString("base64url");
  return { "X-Integration-Key": E.IN_KEY, "X-Integration-Timestamp": ts, "X-Integration-Nonce": nonce, "X-Integration-Signature": sign(o.secret ?? E.IN_SECRET, method, o.signPath ?? path, ts, nonce, body) };
};
async function call(method, path, body, o = {}) {
  const raw = body ? JSON.stringify(body) : "";
  const h = o.headers ?? headers(method, path, raw, o);
  if (body) Object.assign(h, { "Content-Type": "application/json", "Idempotency-Key": body.operationId ?? body.grantId });
  const r = await fetch(E.SH_ORIGIN + path, { method, headers: h, body: o.send ?? (body ? raw : undefined), redirect: "error" });
  const json = await r.json();
  trace.push(`${method} ${path.replace(/[0-9a-f-]{36}/g, "<id>")} -> ${r.status} ${json.success ? "ok" : json.error.code}`);
  return { status: r.status, code: json.error?.code, data: json.data };
}
const trace = [];
const results = [];
const check = (id, name, ok, note = "") => {
  results.push({ id, name, result: ok ? "PASS" : "FAIL", note });
  console.log(`${ok ? "PASS" : "FAIL"}  ${id}  ${name}${ok ? "" : `  ${note}`}`);
};
async function session(email) {
  const post = (path, body, cookie) => fetch(`${E.SH_ORIGIN}/api/v1${path}`, { method: "POST", headers: { "Content-Type": "application/json", Origin: E.SH_ORIGIN, ...(cookie ? { Cookie: cookie } : {}) }, body: JSON.stringify(body) });
  const r = await post("/auth/login", { email, password: seed.accounts[email] });
  const cookie = r.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
  return async (path, body) => {
    const x = await post(path, body, cookie);
    return { status: x.status, ...(await x.json()) };
  };
}

/* Event receiver */
const received = [];
let refuse = true;
if (E.RECEIVER_PORT) {
  https.createServer({ cert: readFileSync(E.RECEIVER_CERT), key: readFileSync(E.RECEIVER_KEY) }, (req, res) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c)).on("end", () => {
      const raw = Buffer.concat(chunks);
      const h = req.headers;
      const good = h["x-integration-key"] === E.OUT_KEY && h["x-integration-signature"] === sign(E.OUT_SECRET, req.method, req.url, h["x-integration-timestamp"], h["x-integration-nonce"], raw);
      const reply = (status, body) => res.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(body));
      if (!good) return received.push({ bad: true }), reply(401, { success: false, error: { code: "INVALID_SIGNATURE", message: "x" } });
      const e = JSON.parse(raw);
      if (refuse) return received.push({ refused: true, ...e }), reply(503, { success: false, error: { code: "TEMPORARILY_UNAVAILABLE", message: "x" } });
      const dup = received.some((x) => x.eventId === e.eventId && !x.refused);
      received.push(e);
      reply(200, { success: true, data: { outcome: dup ? "DUPLICATE" : "APPLIED", eventId: e.eventId, revision: e.revision } });
    });
  }).listen(Number(E.RECEIVER_PORT));
}
const until = async (fn, ms) => {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 500))) if (await fn()) return true;
  return false;
};

const base = () => ({ schemaVersion: 1, linkId: randomUUID(), orderzSubjectId: randomUUID(), courseId: seed.courseId, policyVersion: seed.policyVersion });
const newGrant = (ref) => ({ ...ref, grantId: randomUUID(), issuedAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 3_600_000).toISOString() });
const L = (ref) => `${P}/links/${ref.linkId}`;
const grants = `${P}/activation-grants`;
const student = await session("cstagingstudent1@staging.invalid");
const other = await session("cstagingstudent2@staging.invalid");

const vectors = JSON.parse(readFileSync(new URL("../../docs/integrations/orderzhouse-v1/contract/fixtures/signature-vectors.json", import.meta.url), "utf8")).vectors;
check("C01", "independent verifier matches every signature vector", vectors.every((v) => sign(v.testOnlySecretUtf8, v.method, v.externalPath, v.timestamp, v.nonce, v.rawBody) === v.signature));

const ref = base();
const g = newGrant(ref);
const nonce = randomBytes(18).toString("base64url");
const replay = headers("GET", L(ref), "", { nonce });
const bad = [
  await call("GET", L(ref), null, { signPath: L(ref).replace("/api/v1", "") }),
  await call("GET", L(ref), null, { secret: E.OUT_SECRET }),
  await call("GET", L(ref), null, { skew: -301 }),
  await call("POST", grants, g, { send: JSON.stringify({ ...g, courseId: "x" }) }),
  await call("GET", L(ref), null, { headers: replay }),
  await call("GET", L(ref), null, { headers: replay }),
];
check("C02", "wrong path, key, clock, body and nonce are refused", bad.map((b) => b.code).join() === "INVALID_SIGNATURE,INVALID_SIGNATURE,STALE_REQUEST,INVALID_SIGNATURE,LINK_NOT_FOUND,REPLAYED_REQUEST", bad.map((b) => b.code).join());

const a = await call("POST", grants, g);
const again = await call("POST", grants, g);
const conflict = await call("POST", grants, { ...g, orderzSubjectId: randomUUID() });
check("C03", "grant is idempotent and conflicts on a changed body", a.status === 201 && again.status === 200 && a.data.activationUrl === again.data.activationUrl && conflict.code === "IDEMPOTENCY_CONFLICT", `${a.status} ${a.code} ${again.status} ${conflict.code}`);

const token = a.data.activationUrl.split("#token=")[1];
const consent = await student("/student/orderzhouse/grants/consent", { token, consent: true });
const waiting = await call("GET", L(ref));
const early = await call("GET", `${P}/qualifications/${ref.linkId}/${ref.courseId}`);
check("C04", "consent creates a candidate only", consent.status === 200 && waiting.data.linkStatus === "AWAITING_OH_CONFIRMATION" && waiting.data.enrollmentId === null && early.code === "LINK_NOT_CONFIRMED" && !JSON.stringify(waiting.data).includes(consent.data.confirmationCode));

const forwarded = await other("/student/orderzhouse/grants/consent", { token, consent: true });
const op = { ...ref, operationId: randomUUID(), grantId: g.grantId, candidateId: waiting.data.candidateId, studentId: waiting.data.studentId, confirmationCode: consent.data.confirmationCode };
const wrongCode = await call("POST", `${L(ref)}/confirm`, { ...op, operationId: randomUUID(), confirmationCode: "0000000000" });
const wrongCandidate = await call("POST", `${L(ref)}/confirm`, { ...op, operationId: randomUUID(), candidateId: randomUUID() });
check("C05", "forwarded token, wrong code and wrong candidate are refused", forwarded.status === 400 && wrongCode.code === "CONFIRMATION_INVALID" && wrongCandidate.code === "CONFIRMATION_INVALID", `${forwarded.status} ${wrongCode.code} ${wrongCandidate.code}`);

const confirms = await Promise.all([1, 2, 3].map(() => call("POST", `${L(ref)}/confirm`, op)));
const active = confirms[0].data;
check("C06", "repeated confirmation gives one link and one enrollment", confirms.every((c) => c.status === 200 && JSON.stringify(c.data) === JSON.stringify(active)) && active.linkStatus === "ACTIVE" && active.confirmationOperationId === op.operationId, confirms.map((c) => c.code ?? c.status).join());

const ref2 = base();
const g2 = await call("POST", grants, newGrant(ref2));
const second = await student("/student/orderzhouse/grants/consent", { token: g2.data.activationUrl.split("#token=")[1], consent: true });
check("C07", "one student cannot hold two links", second.error?.code === "STUDENT_ALREADY_LINKED", second.error?.code);

const snap = await call("GET", `${P}/qualifications/${ref.linkId}/${ref.courseId}`);
check("C12", "snapshot has 19 fields and the pinned policy version", Object.keys(snap.data).length === 19 && snap.data.policyVersion === ref.policyVersion && snap.data.qualificationStatus === "NOT_STARTED");

if (E.RECEIVER_PORT) {
  const mine = () => received.filter((e) => e.linkId === ref.linkId);
  const refused = await until(() => mine().some((e) => e.refused), 15_000);
  refuse = false;
  const revoke = await call("POST", `${L(ref)}/revoke`, { schemaVersion: 1, operationId: randomUUID(), linkId: ref.linkId, orderzSubjectId: ref.orderzSubjectId, reasonCode: "USER_REQUEST" });
  const got = await until(() => mine().some((e) => !e.refused && e.qualificationStatus === "REVOKED"), 50_000);
  const ok = mine().filter((e) => !e.refused);
  check("C08", "events are signed, retried after 503 with the same event, and arrive in order", refused && ok[0]?.eventId === mine()[0]?.eventId && ok.every((e, i) => i === 0 || e.revision > ok[i - 1].revision) && !received.some((e) => e.bad), JSON.stringify(mine().map((e) => [e.refused ?? false, e.revision])));
  const terminal = await call("GET", `${P}/qualifications/${ref.linkId}/${ref.courseId}`);
  const reuse = await call("POST", grants, newGrant(ref));
  check("C10", "ended link: terminal REVOKED delivered, readable, never reusable", got && revoke.data.linkStatus === "ENDED" && terminal.data.eventId === ok.at(-1)?.eventId && reuse.code === "LINK_ENDED", reuse.code);
}
console.log(`\n${results.filter((r) => r.result === "PASS").length}/${results.length} passed\n\nHTTP trace (identifiers removed):\n${trace.join("\n")}`);
process.exit(results.some((r) => r.result === "FAIL") ? 1 : 0);
