import { describe, expect, it } from "vitest";
import { isPlausibleSegment, mergeIntervals, summarizeCoverage } from "./playbackIntervals";

const m = (min: number) => min * 60;

describe("playback interval coverage", () => {
  it("30-minute example: 0-6 then seek to 12, play 12-18 => 12 min, 40%", () => {
    const s = summarizeCoverage(
      [
        { start: 0, end: m(6) },
        { start: m(12), end: m(18) },
      ],
      m(30),
    );
    expect(s.uniqueCoveredSeconds).toBe(m(12));
    expect(s.coveragePercent).toBe(40);
    expect(s.unobserved).toEqual([
      { start: m(6), end: m(12) },
      { start: m(18), end: m(30) },
    ]);
    expect(totalGap(s.unobserved)).toBe(m(18));
  });

  it("replaying the same section does not raise unique coverage", () => {
    const s = summarizeCoverage(
      [
        { start: 0, end: 100 },
        { start: 50, end: 100 },
        { start: 0, end: 100 },
      ],
      200,
    );
    expect(s.uniqueCoveredSeconds).toBe(100);
    expect(s.observedPlaybackSeconds).toBe(250);
    expect(s.replaySeconds).toBe(150);
    expect(s.replayed).toEqual([{ start: 0, end: 100 }]);
  });

  it("merges overlapping and out-of-order intervals", () => {
    expect(mergeIntervals([{ start: 30, end: 40 }, { start: 0, end: 10 }, { start: 5, end: 32 }])).toEqual([
      { start: 0, end: 40 },
    ]);
  });

  it("clamps impossible positions to duration", () => {
    const s = summarizeCoverage([{ start: -20, end: 5000 }], 600);
    expect(s.uniqueCoveredSeconds).toBe(600);
    expect(s.coveragePercent).toBe(100);
  });

  it("2x playback: 60s content in 30s wall clock is plausible; 600s in 30s is not", () => {
    expect(isPlausibleSegment({ start: 0, end: 60, rate: 2, wallClockSeconds: 30, duration: 600 })).toBe(true);
    expect(isPlausibleSegment({ start: 0, end: 600, rate: 2, wallClockSeconds: 30, duration: 600 })).toBe(false);
  });

  it("no telemetry => zero coverage, whole video unobserved", () => {
    const s = summarizeCoverage([], 300);
    expect(s.uniqueCoveredSeconds).toBe(0);
    expect(s.unobserved).toEqual([{ start: 0, end: 300 }]);
  });
});

function totalGap(ivs: { start: number; end: number }[]) {
  return ivs.reduce((a, b) => a + b.end - b.start, 0);
}
