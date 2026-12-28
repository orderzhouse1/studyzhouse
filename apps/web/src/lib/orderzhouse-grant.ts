/** Per-tab hand-over of the single-use OrderzHouse grant token between the landing page and the confirmation page. */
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
