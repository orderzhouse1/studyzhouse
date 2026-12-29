import { createCipheriv, createDecipheriv, createHash, createHmac, hkdfSync, randomBytes, randomInt } from "node:crypto";

/** Secrets of the account-linking flow. Everything is keyed with ORDERZHOUSE_LINKING_SECRET, separated per purpose. */
const key = (secret: string, purpose: string) => Buffer.from(hkdfSync("sha256", secret, "", `orderzhouse-linking:${purpose}`, 32));

export const newBrowserToken = () => `OZG-${randomBytes(32).toString("hex").toUpperCase()}`;
export const hashBrowserToken = (token: string) => createHash("sha256").update(token).digest("hex");

/** Recoverable copy for idempotent grant replies; bound to its grant and deleted once used or expired. */
export function sealToken(secret: string, grantId: string, token: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(secret, "token"), iv).setAAD(Buffer.from(grantId));
  const body = Buffer.concat([c.update(token, "utf8"), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]).toString("base64");
}
export function openToken(secret: string, grantId: string, sealed: string): string | null {
  try {
    const b = Buffer.from(sealed, "base64");
    const d = createDecipheriv("aes-256-gcm", key(secret, "token"), b.subarray(0, 12)).setAAD(Buffer.from(grantId)).setAuthTag(b.subarray(12, 28));
    return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString("utf8");
  } catch {
    return null;
  }
}

const CODE_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
export const newConfirmationCode = () => Array.from({ length: 10 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join("");
export const hashConfirmationCode = (secret: string, candidateId: string, code: string) => createHmac("sha256", key(secret, "code")).update(`${candidateId}:${code}`).digest("hex");
/** Keyed, because the operation body contains the confirmation code. */
export const digestOperation = (secret: string, fields: unknown[]) => createHmac("sha256", key(secret, "operation")).update(JSON.stringify(fields)).digest("hex");
