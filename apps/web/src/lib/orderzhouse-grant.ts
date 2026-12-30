/** Per-tab hand-over of the single-use OrderzHouse grant token between the landing page and the confirmation page. */
export const ORDERZHOUSE_CONFIRM_PATH = "/student/orderzhouse";
const KEY = "sh-orderzhouse-grant";
const TOKEN = /^OZG-[0-9a-f]{64}$/i;

export function saveGrantTokenFromHash(hash: string): boolean {
  const token = new URLSearchParams(hash.replace(/^#/, "")).get("token") ?? "";
  if (!TOKEN.test(token)) return false;
  sessionStorage.setItem(KEY, token);
  return true;
}
export const readGrantToken = () => sessionStorage.getItem(KEY);
export const clearGrantToken = () => sessionStorage.removeItem(KEY);

/** The confirmation code is shown once by the server; this tab keeps it so that a reload does not lose it. */
const CONSENT_KEY = "sh-orderzhouse-consent";
export const savePendingConsent = (c: { confirmationExpiresAt: string }) => sessionStorage.setItem(CONSENT_KEY, JSON.stringify(c));
export const clearPendingConsent = () => sessionStorage.removeItem(CONSENT_KEY);
export function readPendingConsent<T extends { confirmationExpiresAt: string }>(): T | null {
  try {
    const c = JSON.parse(sessionStorage.getItem(CONSENT_KEY) ?? "null") as T | null;
    if (c && new Date(c.confirmationExpiresAt).getTime() > Date.now()) return c;
  } catch {
    /* treated as absent */
  }
  clearPendingConsent();
  return null;
}
