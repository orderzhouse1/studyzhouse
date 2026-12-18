/**
 * Pure playback-interval math for learning telemetry.
 *
 * All positions are in seconds of *content* time (video position), never wall-clock.
 * Unique coverage = union of observed played intervals, clamped to [0, duration].
 */

export type Interval = { start: number; end: number };

/** Normalize, clamp to [0, duration] and drop empty/invalid intervals. */
export function clampIntervals(intervals: Interval[], duration: number): Interval[] {
  const out: Interval[] = [];
  for (const iv of intervals) {
    if (!Number.isFinite(iv.start) || !Number.isFinite(iv.end)) continue;
    const s = Math.max(0, Math.min(iv.start, duration));
    const e = Math.max(0, Math.min(iv.end, duration));
    if (e > s) out.push({ start: s, end: e });
  }
  return out;
}

/** Merge overlapping or touching intervals. Returns sorted, disjoint intervals. */
export function mergeIntervals(intervals: Interval[], epsilon = 0.5): Interval[] {
  const sorted = intervals
    .filter((iv) => iv.end > iv.start)
    .map((iv) => ({ ...iv }))
    .sort((a, b) => a.start - b.start);
  const merged: Interval[] = [];
  for (const iv of sorted) {
    const last = merged[merged.length - 1];
    if (last && iv.start <= last.end + epsilon) {
      last.end = Math.max(last.end, iv.end);
    } else {
      merged.push(iv);
    }
  }
  return merged;
}

export function totalLength(intervals: Interval[]): number {
  return intervals.reduce((sum, iv) => sum + (iv.end - iv.start), 0);
}

/** Complement of merged coverage inside [0, duration]. */
export function unobservedIntervals(merged: Interval[], duration: number): Interval[] {
  const gaps: Interval[] = [];
  let cursor = 0;
  for (const iv of merged) {
    if (iv.start > cursor) gaps.push({ start: cursor, end: iv.start });
    cursor = Math.max(cursor, iv.end);
  }
  if (cursor < duration) gaps.push({ start: cursor, end: duration });
  return gaps.filter((g) => g.end - g.start >= 0.5);
}

/**
 * Segments watched more than once (content replay). Sweep line over raw intervals.
 */
export function replayIntervals(raw: Interval[]): Interval[] {
  const points: Array<{ t: number; d: number }> = [];
  for (const iv of raw) {
    if (iv.end <= iv.start) continue;
    points.push({ t: iv.start, d: 1 }, { t: iv.end, d: -1 });
  }
  points.sort((a, b) => a.t - b.t || a.d - b.d);
  const out: Interval[] = [];
  let depth = 0;
  let openAt: number | null = null;
  for (const p of points) {
    const prev = depth;
    depth += p.d;
    if (prev < 2 && depth >= 2) openAt = p.t;
    if (prev >= 2 && depth < 2 && openAt !== null) {
      if (p.t > openAt) out.push({ start: openAt, end: p.t });
      openAt = null;
    }
  }
  return mergeIntervals(out, 0);
}

export type CoverageSummary = {
  durationSeconds: number;
  uniqueCoveredSeconds: number;
  coveragePercent: number;
  observedPlaybackSeconds: number;
  replaySeconds: number;
  covered: Interval[];
  unobserved: Interval[];
  replayed: Interval[];
};

export function summarizeCoverage(raw: Interval[], duration: number): CoverageSummary {
  const clamped = clampIntervals(raw, duration);
  const covered = mergeIntervals(clamped);
  const unique = totalLength(covered);
  const observed = totalLength(clamped);
  const round = (n: number) => Math.round(n * 100) / 100;
  return {
    durationSeconds: duration,
    uniqueCoveredSeconds: round(unique),
    coveragePercent: duration > 0 ? round(Math.min(100, (unique / duration) * 100)) : 0,
    observedPlaybackSeconds: round(observed),
    replaySeconds: round(Math.max(0, observed - unique)),
    covered: covered.map((c) => ({ start: round(c.start), end: round(c.end) })),
    unobserved: unobservedIntervals(covered, duration).map((c) => ({ start: round(c.start), end: round(c.end) })),
    replayed: replayIntervals(clamped).map((c) => ({ start: round(c.start), end: round(c.end) })),
  };
}

/**
 * Plausibility check for a client-reported played segment.
 * A segment of content length L played at rate r needs ≈ L / r wall-clock seconds.
 * We reject segments whose content advance exceeds what the elapsed wall-clock
 * time could produce (with tolerance), which catches forged "I watched it all" jumps.
 */
export function isPlausibleSegment(args: {
  start: number;
  end: number;
  rate: number;
  wallClockSeconds: number;
  duration: number;
  toleranceSeconds?: number;
}): boolean {
  const { start, end, rate, wallClockSeconds, duration } = args;
  const tol = args.toleranceSeconds ?? 3;
  if (!(end > start) || start < 0 || end > duration + tol) return false;
  if (!(rate > 0 && rate <= 4)) return false;
  if (!(wallClockSeconds >= 0)) return false;
  const maxContent = wallClockSeconds * rate + tol;
  return end - start <= maxContent;
}
