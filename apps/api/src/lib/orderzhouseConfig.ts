import { z } from "zod";

import { loadEnv } from "../config/env.js";

const keyId = z.string().regex(/^[A-Za-z0-9._-]{4,64}$/);
/** 32 random bytes as 64 lowercase hex characters; the configured string itself (UTF-8) is the HMAC key. */
const secret = z.string().regex(/^[0-9a-f]{64}$/);
const origin = z.string().url().refine((u) => new URL(u).origin === u, "must be an origin without a path or trailing slash");

const schema = z.object({
  /** Keeps credentials, nonces and records of the two environments apart. */
  ORDERZHOUSE_ENVIRONMENT: z.enum(["local", "staging", "production"]),
  ORDERZHOUSE_BASE_URL: origin,
  /** Public StudyzHouse browser origin used in links; CLIENT_ORIGIN unless set. */
  ORDERZHOUSE_BROWSER_ORIGIN: origin.optional(),
  /** Fixed OrderzHouse page the student returns to after consenting (no secret, no parameters). */
  ORDERZHOUSE_CONTINUATION_URL: z.string().url().startsWith("https://").optional(),
  /** OrderzHouse -> StudyzHouse */
  ORDERZHOUSE_INBOUND_KEY_ID: keyId,
  ORDERZHOUSE_INBOUND_SECRET: secret,
  /** Still accepted during a bounded rotation. */
  ORDERZHOUSE_INBOUND_PREVIOUS_KEY_ID: keyId.optional(),
  ORDERZHOUSE_INBOUND_PREVIOUS_SECRET: secret.optional(),
  /** StudyzHouse -> OrderzHouse */
  ORDERZHOUSE_OUTBOUND_KEY_ID: keyId,
  ORDERZHOUSE_OUTBOUND_SECRET: secret,
  /** Protects browser tokens and confirmation codes. Independent of JWT and of the activation-code pepper. */
  ORDERZHOUSE_LINKING_SECRET: secret,
  /** Existing ADMIN/SUPER_ADMIN account recorded as creator of the underlying activation codes. */
  ORDERZHOUSE_GRANT_ISSUER_USER_ID: z.string().min(1),
});

export type OrderzhouseConfig = {
  environment: "local" | "staging" | "production";
  baseUrl: string;
  inboundKeys: Map<string, string>;
  outbound: { keyId: string; secret: string };
  linkingSecret: string;
  grantIssuerUserId: string;
  browserOrigin: string;
  continuationUrl: string | null;
};

const isLoopback = (u: string) => ["localhost", "127.0.0.1", "[::1]"].includes(new URL(u).hostname);
let warned = "";

/** Null unless the integration is switched on and completely, safely configured. Never logs values. */
export function orderzhouseConfig(): OrderzhouseConfig | null {
  const env = loadEnv();
  if (env.ORDERZHOUSE_INTEGRATION_ENABLED !== "true") return null;
  // Compose files pass unset optional variables as empty strings.
  const parsed = schema.safeParse(Object.fromEntries(Object.keys(schema.shape).map((k) => [k, process.env[k] || undefined])));
  const problems = parsed.success ? [] : parsed.error.issues.map((i) => i.path.join("."));
  const c = parsed.data;
  if (c) {
    const local = c.ORDERZHOUSE_ENVIRONMENT === "local";
    if (!c.ORDERZHOUSE_BASE_URL.startsWith("https://") && !(local && isLoopback(c.ORDERZHOUSE_BASE_URL))) problems.push("ORDERZHOUSE_BASE_URL (https required)");
    if (!(c.ORDERZHOUSE_BROWSER_ORIGIN ?? env.CLIENT_ORIGIN).startsWith("https://")) problems.push("ORDERZHOUSE_BROWSER_ORIGIN (https required)");
    if (local && env.NODE_ENV === "production") problems.push("ORDERZHOUSE_ENVIRONMENT (local is not allowed here)");
    const secrets = [c.ORDERZHOUSE_INBOUND_SECRET, c.ORDERZHOUSE_INBOUND_PREVIOUS_SECRET, c.ORDERZHOUSE_OUTBOUND_SECRET, c.ORDERZHOUSE_LINKING_SECRET, env.JWT_ACCESS_SECRET].filter(Boolean);
    // The pepper may temporarily equal the JWT secret (see the pepper procedure), but never one of these.
    if (new Set(secrets).size !== secrets.length || (env.ACTIVATION_CODE_PEPPER && secrets.slice(0, -1).includes(env.ACTIVATION_CODE_PEPPER))) problems.push("secrets must all be different");
    if (c.ORDERZHOUSE_INBOUND_KEY_ID === c.ORDERZHOUSE_OUTBOUND_KEY_ID) problems.push("key ids must be different");
  }
  if (problems.length || !c) {
    const msg = [...new Set(problems)].join(", ");
    if (msg !== warned) console.error(`[orderzhouse] integration enabled but not usable. Check: ${msg}`);
    warned = msg;
    return null;
  }
  const inboundKeys = new Map([[c.ORDERZHOUSE_INBOUND_KEY_ID, c.ORDERZHOUSE_INBOUND_SECRET]]);
  if (c.ORDERZHOUSE_INBOUND_PREVIOUS_KEY_ID && c.ORDERZHOUSE_INBOUND_PREVIOUS_SECRET && !inboundKeys.has(c.ORDERZHOUSE_INBOUND_PREVIOUS_KEY_ID)) {
    inboundKeys.set(c.ORDERZHOUSE_INBOUND_PREVIOUS_KEY_ID, c.ORDERZHOUSE_INBOUND_PREVIOUS_SECRET);
  }
  return {
    environment: c.ORDERZHOUSE_ENVIRONMENT,
    baseUrl: c.ORDERZHOUSE_BASE_URL,
    inboundKeys,
    outbound: { keyId: c.ORDERZHOUSE_OUTBOUND_KEY_ID, secret: c.ORDERZHOUSE_OUTBOUND_SECRET },
    linkingSecret: c.ORDERZHOUSE_LINKING_SECRET,
    grantIssuerUserId: c.ORDERZHOUSE_GRANT_ISSUER_USER_ID,
    browserOrigin: c.ORDERZHOUSE_BROWSER_ORIGIN ?? env.CLIENT_ORIGIN,
    continuationUrl: c.ORDERZHOUSE_CONTINUATION_URL ?? null,
  };
}
