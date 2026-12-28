import { z } from "zod";

import { loadEnv } from "../config/env.js";

const keyId = z.string().regex(/^[A-Za-z0-9._-]{4,64}$/);
const secret = z.string().min(32);

const schema = z
  .object({
    ORDERZHOUSE_BASE_URL: z.string().url(),
    /** OrderzHouse -> StudyzHouse */
    ORDERZHOUSE_INBOUND_KEY_ID: keyId,
    ORDERZHOUSE_INBOUND_SECRET: secret,
    /** Still accepted during rotation. */
    ORDERZHOUSE_INBOUND_PREVIOUS_KEY_ID: keyId.optional(),
    ORDERZHOUSE_INBOUND_PREVIOUS_SECRET: secret.optional(),
    /** StudyzHouse -> OrderzHouse */
    ORDERZHOUSE_OUTBOUND_KEY_ID: keyId,
    ORDERZHOUSE_OUTBOUND_SECRET: secret,
    /** Existing ADMIN/SUPER_ADMIN account recorded as creator of the underlying activation codes. */
    ORDERZHOUSE_GRANT_ISSUER_USER_ID: z.string().min(1),
    ORDERZHOUSE_GRANT_TTL_MINUTES: z.coerce.number().int().min(5).max(1440).default(30),
  })
  .refine((c) => c.ORDERZHOUSE_INBOUND_SECRET !== c.ORDERZHOUSE_OUTBOUND_SECRET, { path: ["ORDERZHOUSE_OUTBOUND_SECRET"], message: "must differ from the inbound secret" });

export type OrderzhouseConfig = {
  baseUrl: string;
  inboundKeys: Map<string, string>;
  outbound: { keyId: string; secret: string };
  grantIssuerUserId: string;
  grantTtlMs: number;
  clientOrigin: string;
};

let warned = "";

/** Null unless the integration is switched on and completely, safely configured. Never logs values. */
export function orderzhouseConfig(): OrderzhouseConfig | null {
  const env = loadEnv();
  if (env.ORDERZHOUSE_INTEGRATION_ENABLED !== "true") return null;
  const parsed = schema.safeParse(process.env);
  const problems = parsed.success ? [] : parsed.error.issues.map((i) => i.path.join("."));
  if (parsed.success && env.NODE_ENV === "production" && !parsed.data.ORDERZHOUSE_BASE_URL.startsWith("https://")) problems.push("ORDERZHOUSE_BASE_URL (https required)");
  if (problems.length || !parsed.success) {
    const msg = [...new Set(problems)].join(", ");
    if (msg !== warned) console.error(`[orderzhouse] integration enabled but not usable. Check: ${msg}`);
    warned = msg;
    return null;
  }
  const c = parsed.data;
  const inboundKeys = new Map([[c.ORDERZHOUSE_INBOUND_KEY_ID, c.ORDERZHOUSE_INBOUND_SECRET]]);
  if (c.ORDERZHOUSE_INBOUND_PREVIOUS_KEY_ID && c.ORDERZHOUSE_INBOUND_PREVIOUS_SECRET && !inboundKeys.has(c.ORDERZHOUSE_INBOUND_PREVIOUS_KEY_ID)) {
    inboundKeys.set(c.ORDERZHOUSE_INBOUND_PREVIOUS_KEY_ID, c.ORDERZHOUSE_INBOUND_PREVIOUS_SECRET);
  }
  return {
    baseUrl: c.ORDERZHOUSE_BASE_URL.replace(/\/+$/, ""),
    inboundKeys,
    outbound: { keyId: c.ORDERZHOUSE_OUTBOUND_KEY_ID, secret: c.ORDERZHOUSE_OUTBOUND_SECRET },
    grantIssuerUserId: c.ORDERZHOUSE_GRANT_ISSUER_USER_ID,
    grantTtlMs: c.ORDERZHOUSE_GRANT_TTL_MINUTES * 60_000,
    clientOrigin: env.CLIENT_ORIGIN.replace(/\/+$/, ""),
  };
}
