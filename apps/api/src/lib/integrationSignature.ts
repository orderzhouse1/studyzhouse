import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * Shared contract V1 request signature, identical in both directions:
 *
 *   v1\nMETHOD\nEXTERNAL_PATH\nTIMESTAMP\nNONCE\nSHA256_HEX(raw body)
 *
 * EXTERNAL_PATH is the exact path of the request on the wire, including /api or /api/v1. TIMESTAMP is unix seconds.
 * The secret is used as its UTF-8 bytes. Signature is "v1=" + hex(HMAC-SHA256(secret, string)).
 */
export const SIGNATURE_HEADERS = {
  key: "x-integration-key",
  timestamp: "x-integration-timestamp",
  nonce: "x-integration-nonce",
  signature: "x-integration-signature",
} as const;

export const MAX_CLOCK_SKEW_SECONDS = 300;

export function signRequest(secret: string, r: { method: string; path: string; timestamp: string; nonce: string; body: Buffer | string }): string {
  const bodyHash = createHash("sha256").update(r.body).digest("hex");
  return "v1=" + createHmac("sha256", secret).update(["v1", r.method.toUpperCase(), r.path, r.timestamp, r.nonce, bodyHash].join("\n")).digest("hex");
}

export function signedHeaders(key: { keyId: string; secret: string }, r: { method: string; path: string; body: Buffer | string }, now = Date.now()): Record<string, string> {
  const timestamp = String(Math.floor(now / 1000));
  const nonce = randomBytes(16).toString("hex");
  return {
    [SIGNATURE_HEADERS.key]: key.keyId,
    [SIGNATURE_HEADERS.timestamp]: timestamp,
    [SIGNATURE_HEADERS.nonce]: nonce,
    [SIGNATURE_HEADERS.signature]: signRequest(key.secret, { ...r, timestamp, nonce }),
  };
}

export function signaturesMatch(a: string, b: string): boolean {
  const x = createHash("sha256").update(a).digest();
  const y = createHash("sha256").update(b).digest();
  return timingSafeEqual(x, y);
}
