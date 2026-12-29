/**
 * Professional track: a used-up block of attempts reopens by itself after a cooldown; there is no permanent lockout.
 * All attempts stay in the history. `endedAt` holds the attempts that count, oldest first.
 */
export function attemptWindow(endedAt: Date[], max: number | null, cooldownHours: number, now = new Date()): { usedInBlock: number; retryAt: Date | null } {
  const n = endedAt.length;
  if (max == null || max < 1 || n === 0) return { usedInBlock: 0, retryAt: null };
  const inBlock = n % max;
  if (inBlock > 0) return { usedInBlock: inBlock, retryAt: null };
  const retryAt = new Date(endedAt[n - 1]!.getTime() + cooldownHours * 3_600_000);
  return retryAt > now ? { usedInBlock: max, retryAt } : { usedInBlock: 0, retryAt: null };
}

export const retryAtText = (d: Date) => `يمكنك المحاولة مجددًا بعد ${d.toISOString().slice(0, 16).replace("T", " ")} (UTC).`;
