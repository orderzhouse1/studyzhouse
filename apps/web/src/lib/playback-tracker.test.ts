import assert from "node:assert/strict";
import { test } from "node:test";

import { PlaybackTracker, type TrackerBatch } from "./playback-tracker";

function harness() {
  let clock = 1_000_000;
  let time = 0;
  let rate = 1;
  let hidden = false;
  const sent: TrackerBatch[] = [];
  const t = new PlaybackTracker({
    lessonId: "lesson1",
    videoId: "vid",
    probe: { getCurrentTime: () => time, getDuration: () => 1800, getPlaybackRate: () => rate },
    send: async (b) => {
      sent.push(b);
      return true;
    },
    now: () => clock,
    heartbeatMs: 15_000,
    flushMs: 1e12,
    storage: null,
    isHidden: () => hidden,
  });
  /** advance wall clock by `secs`, playing content at current rate, ticking each second */
  const play = (secs: number) => {
    for (let i = 0; i < secs; i++) {
      clock += 1000;
      time += rate;
      t.tick();
    }
  };
  const all = () => {
    const q = t.peek();
    return {
      events: [...sent.flatMap((b) => b.events), ...q.events],
      segments: [...sent.flatMap((b) => b.segments), ...q.segments],
    };
  };
  return {
    t,
    sent,
    all,
    play,
    seek: (to: number) => {
      time = to;
    },
    setRate: (r: number) => {
      rate = r;
      t.onRateChange(r);
    },
    setHidden: (h: boolean) => {
      hidden = h;
      t.onVisibilityChange();
    },
  };
}

const coverage = (segs: { start: number; end: number }[]) => {
  const s = [...segs].sort((a, b) => a.start - b.start);
  let total = 0;
  let curS = -1;
  let curE = -1;
  for (const x of s) {
    if (x.start > curE) {
      if (curE > curS) total += curE - curS;
      curS = x.start;
      curE = x.end;
    } else curE = Math.max(curE, x.end);
  }
  if (curE > curS) total += curE - curS;
  return total;
};

test("30-minute example produces 0–360 and 720–1080 segments and one forward seek", () => {
  const h = harness();
  h.t.onStateChange(1);
  h.play(360);
  h.seek(720);
  h.play(360);
  h.t.onStateChange(2);
  const { events, segments } = h.all();
  // Seek detection is bounded by the 1s poll interval: at most 1s lost per seek.
  assert.ok(Math.abs(coverage(segments) - 720) <= 1);
  const seeks = events.filter((e) => e.type === "VIDEO_SEEK");
  assert.equal(seeks.length, 1);
  assert.ok(Math.abs(seeks[0].prevPosition! - 360) <= 1);
  assert.ok(Math.abs(seeks[0].position! - 721) <= 1);
  assert.equal(events[0].type, "VIDEO_START");
  assert.ok(events.some((e) => e.type === "VIDEO_HEARTBEAT"));
});

test("pause → resume; backward seek replays without increasing coverage", () => {
  const h = harness();
  h.t.onStateChange(1);
  h.play(100);
  h.t.onStateChange(2);
  h.t.onStateChange(1);
  h.seek(20);
  h.play(50);
  h.t.onStateChange(2);
  const { events, segments } = h.all();
  assert.ok(events.some((e) => e.type === "VIDEO_RESUME"));
  assert.ok(events.some((e) => e.type === "VIDEO_SEEK" && e.position! < e.prevPosition!));
  assert.ok(Math.abs(coverage(segments) - 100) <= 1.5);
});

test("2x speed: content advances twice wall clock", () => {
  const h = harness();
  h.t.onStateChange(1);
  h.setRate(2);
  h.play(30);
  h.t.onStateChange(2);
  const segs = h.all().segments;
  const content = segs.reduce((a, s) => a + s.end - s.start, 0);
  const wall = segs.reduce((a, s) => a + s.wallClockSeconds, 0);
  assert.ok(Math.abs(content - 60) <= 1);
  assert.ok(Math.abs(wall - 30) <= 1);
  assert.ok(segs.every((s) => s.rate === 2));
});

test("hidden-tab playback is flagged on segments", () => {
  const h = harness();
  h.t.onStateChange(1);
  h.play(10);
  h.setHidden(true);
  h.play(10);
  h.t.onStateChange(2);
  const segs = h.all().segments;
  assert.ok(segs.some((s) => s.hidden));
  assert.ok(segs.some((s) => !s.hidden));
});

test("failed send is re-queued for retry (network interruption)", async () => {
  let fail = true;
  const sent: TrackerBatch[] = [];
  let time = 0;
  let clock = 0;
  const t = new PlaybackTracker({
    lessonId: "l",
    videoId: "v",
    probe: { getCurrentTime: () => time, getDuration: () => 100, getPlaybackRate: () => 1 },
    send: async (b) => {
      if (fail) return false;
      sent.push(b);
      return true;
    },
    now: () => clock,
    flushMs: 1e12,
    storage: null,
  });
  t.onStateChange(1);
  clock += 5000;
  time = 5;
  t.onStateChange(2);
  await t.flush(false);
  assert.equal(sent.length, 0);
  fail = false;
  await t.flush(false);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].segments.length, 1);
  assert.deepEqual(sent[0].events.map((e) => e.type), ["VIDEO_START", "VIDEO_PAUSE"]);
});

test("buffering closes the segment and is reported", () => {
  const h = harness();
  h.t.onStateChange(1);
  h.play(10);
  h.t.onStateChange(3);
  const { events, segments } = h.all();
  assert.ok(events.some((e) => e.type === "VIDEO_BUFFERING"));
  assert.equal(segments.length, 1);
});

test("exit after the player detached (reports 0) logs the last observed position", () => {
  const h = harness();
  h.t.onStateChange(1);
  h.play(90);
  h.seek(0); // detached iframe reports 0 during unmount
  h.t.onExit();
  const exit = h.all().events.find((e) => e.type === "LESSON_EXIT");
  assert.ok(exit);
  assert.ok((exit.position ?? 0) >= 89, `exit position ${exit.position}`);
  assert.ok(coverage(h.all().segments) >= 89);
});
