/**
 * Browser playback telemetry for lesson videos.
 *
 * Observes the player through its public API only (state, currentTime, rate).
 * Produces control events and *played content segments*; the server merges
 * segments into unique coverage. Nothing here claims proof of attention.
 */

export type TrackerEventType =
  | "VIDEO_START"
  | "VIDEO_PAUSE"
  | "VIDEO_RESUME"
  | "VIDEO_SEEK"
  | "VIDEO_RATE_CHANGE"
  | "VIDEO_BUFFERING"
  | "VIDEO_ENDED"
  | "VIDEO_HEARTBEAT"
  | "VISIBILITY_CHANGE"
  | "LESSON_EXIT";

export type TrackerEvent = {
  eventId: string;
  seq: number;
  type: TrackerEventType;
  position?: number;
  prevPosition?: number;
  rate?: number;
  visibility?: "visible" | "hidden";
  clientTs: number;
};

export type TrackerSegment = {
  segmentId: string;
  start: number;
  end: number;
  rate: number;
  wallClockSeconds: number;
  hidden: boolean;
};

export type TrackerBatch = {
  lessonId: string;
  sessionId: string;
  videoId: string;
  playerDuration?: number;
  events: TrackerEvent[];
  segments: TrackerSegment[];
};

export type PlayerProbe = {
  getCurrentTime(): number;
  getDuration(): number;
  getPlaybackRate(): number;
};

export type TrackerOptions = {
  lessonId: string;
  videoId: string;
  probe: PlayerProbe;
  send: (batch: TrackerBatch, opts: { keepalive: boolean }) => Promise<boolean>;
  now?: () => number;
  heartbeatMs?: number;
  flushMs?: number;
  storage?: Pick<Storage, "getItem" | "setItem" | "removeItem"> | null;
  isHidden?: () => boolean;
};

/** Seek is assumed when position drifts more than this beyond expected playback. */
const SEEK_TOLERANCE_SECONDS = 2.5;
const MAX_QUEUE = 300;
const STORAGE_KEY = "sh_playback_pending_v1";

export function randomId(len = 16): string {
  const a = new Uint8Array(len);
  globalThis.crypto.getRandomValues(a);
  return Array.from(a, (b) => "abcdefghijklmnopqrstuvwxyz0123456789"[b % 36]).join("");
}

export class PlaybackTracker {
  readonly sessionId = `s${randomId(20)}`;
  private seq = 0;
  private events: TrackerEvent[] = [];
  private segments: TrackerSegment[] = [];
  private playing = false;
  private started = false;
  private seg: { start: number; wallStart: number; rate: number; hidden: boolean } | null = null;
  private lastPos = 0;
  private lastPollAt = 0;
  private lastHeartbeatAt = 0;
  private lastFlushAt = 0;
  private sending = false;
  private readonly now: () => number;
  private readonly hb: number;
  private readonly flushMs: number;

  constructor(private readonly o: TrackerOptions) {
    this.now = o.now ?? (() => Date.now());
    this.hb = o.heartbeatMs ?? 15_000;
    this.flushMs = o.flushMs ?? 10_000;
    this.lastFlushAt = this.now();
  }

  private pos(): number {
    const t = Number(this.o.probe.getCurrentTime());
    return Number.isFinite(t) && t >= 0 ? t : this.lastPos;
  }
  private rate(): number {
    const r = Number(this.o.probe.getPlaybackRate());
    return Number.isFinite(r) && r > 0 ? r : 1;
  }
  private hidden(): boolean {
    return this.o.isHidden?.() ?? false;
  }

  private emit(type: TrackerEventType, extra: Partial<TrackerEvent> = {}) {
    this.events.push({ eventId: `e${randomId(14)}`, seq: this.seq++, type, clientTs: this.now(), ...extra });
    this.trim();
  }

  private openSegment(at: number) {
    this.seg = { start: at, wallStart: this.now(), rate: this.rate(), hidden: this.hidden() };
  }

  private closeSegment(at: number) {
    const s = this.seg;
    this.seg = null;
    if (!s) return;
    const end = at;
    if (end - s.start < 0.5) return;
    this.segments.push({
      segmentId: `g${randomId(14)}`,
      start: round(s.start),
      end: round(end),
      rate: s.rate,
      wallClockSeconds: round((this.now() - s.wallStart) / 1000),
      hidden: s.hidden,
    });
    this.trim();
  }

  private trim() {
    if (this.events.length > MAX_QUEUE) this.events.splice(0, this.events.length - MAX_QUEUE);
    if (this.segments.length > MAX_QUEUE) this.segments.splice(0, this.segments.length - MAX_QUEUE);
  }

  /** YouTube states: -1 unstarted, 0 ended, 1 playing, 2 paused, 3 buffering, 5 cued */
  onStateChange(state: number) {
    const p = this.pos();
    if (state === 1) {
      if (this.playing) return;
      this.playing = true;
      this.emit(this.started ? "VIDEO_RESUME" : "VIDEO_START", { position: p, rate: this.rate() });
      this.started = true;
      this.lastPos = p;
      this.lastPollAt = this.now();
      this.lastHeartbeatAt = this.now();
      this.openSegment(p);
      return;
    }
    if (!this.playing) return;
    this.playing = false;
    // Close at last trusted position (avoid counting a seek target as watched).
    const closeAt = Math.abs(p - this.expectedPos()) <= SEEK_TOLERANCE_SECONDS ? p : this.lastPos;
    this.closeSegment(closeAt);
    if (closeAt !== p) this.emit("VIDEO_SEEK", { position: p, prevPosition: closeAt });
    this.lastPos = p;
    if (state === 2) this.emit("VIDEO_PAUSE", { position: p });
    else if (state === 3) this.emit("VIDEO_BUFFERING", { position: p });
    else if (state === 0) this.emit("VIDEO_ENDED", { position: p });
    void this.flush(state === 0);
  }

  onRateChange(newRate: number) {
    const p = this.pos();
    if (this.playing) {
      this.closeSegment(p);
      this.openSegment(p);
    }
    this.emit("VIDEO_RATE_CHANGE", { position: p, rate: newRate });
  }

  private expectedPos(): number {
    if (!this.seg) return this.lastPos;
    return this.lastPos + ((this.now() - this.lastPollAt) / 1000) * this.seg.rate;
  }

  /** Call ~every second. Detects seeks during playback, emits heartbeats, flushes. */
  tick() {
    if (this.playing) {
      const p = this.pos();
      const expected = this.expectedPos();
      if (Math.abs(p - expected) > SEEK_TOLERANCE_SECONDS) {
        this.closeSegment(this.lastPos);
        this.emit("VIDEO_SEEK", { position: p, prevPosition: round(this.lastPos) });
        this.openSegment(p);
      }
      this.lastPos = p;
      this.lastPollAt = this.now();
      if (this.now() - this.lastHeartbeatAt >= this.hb) {
        this.lastHeartbeatAt = this.now();
        this.emit("VIDEO_HEARTBEAT", { position: p, rate: this.rate(), visibility: this.hidden() ? "hidden" : "visible" });
        // Split the segment so progress survives an abrupt close.
        this.closeSegment(p);
        this.openSegment(p);
      }
    }
    if (this.now() - this.lastFlushAt >= this.flushMs || this.events.length + this.segments.length >= 40) {
      void this.flush(false);
    }
  }

  onVisibilityChange() {
    const hidden = this.hidden();
    const p = this.pos();
    this.emit("VISIBILITY_CHANGE", { position: p, visibility: hidden ? "hidden" : "visible" });
    if (this.playing) {
      this.closeSegment(p);
      this.openSegment(p);
    }
    if (hidden) void this.flush(true);
  }

  /** Page is going away (observed). Persists unsent data for the next visit. */
  onExit() {
    // On unmount the player iframe is often already detached and reports 0;
    // fall back to the last observed position instead of logging a false "0:00".
    const raw = this.pos();
    const p = raw === 0 && this.lastPos > 0 ? this.lastPos : raw;
    if (this.playing) this.closeSegment(p);
    this.playing = false;
    this.emit("LESSON_EXIT", { position: p });
    const b = this.takeBatch();
    if (!b) return;
    this.persist(b);
    void this.o.send(b, { keepalive: true }).then((ok) => ok && this.clearPersisted(b));
  }

  private takeBatch(): TrackerBatch | null {
    if (!this.events.length && !this.segments.length) return null;
    const d = Number(this.o.probe.getDuration());
    const b: TrackerBatch = {
      lessonId: this.o.lessonId,
      sessionId: this.sessionId,
      videoId: this.o.videoId,
      playerDuration: Number.isFinite(d) && d > 0 ? round(d) : undefined,
      events: this.events.splice(0, 100),
      segments: this.segments.splice(0, 100),
    };
    return b;
  }

  async flush(keepalive: boolean): Promise<void> {
    if (this.sending) return;
    const b = this.takeBatch();
    this.lastFlushAt = this.now();
    if (!b) return;
    this.sending = true;
    try {
      const ok = await this.o.send(b, { keepalive });
      if (!ok) this.requeue(b);
    } catch {
      this.requeue(b);
    } finally {
      this.sending = false;
    }
  }

  private requeue(b: TrackerBatch) {
    // Offline / server error: keep for retry (bounded). Server dedups by id.
    this.events.unshift(...b.events);
    this.segments.unshift(...b.segments);
    this.trim();
  }

  private persist(b: TrackerBatch) {
    try {
      const s = this.o.storage;
      if (!s) return;
      const all: TrackerBatch[] = JSON.parse(s.getItem(STORAGE_KEY) ?? "[]");
      all.push(b);
      s.setItem(STORAGE_KEY, JSON.stringify(all.slice(-10)));
    } catch {
      /* storage unavailable */
    }
  }

  private clearPersisted(b: TrackerBatch) {
    try {
      const s = this.o.storage;
      if (!s) return;
      const all: TrackerBatch[] = JSON.parse(s.getItem(STORAGE_KEY) ?? "[]");
      const rest = all.filter((x) => !(x.sessionId === b.sessionId && x.events[0]?.eventId === b.events[0]?.eventId));
      if (rest.length) s.setItem(STORAGE_KEY, JSON.stringify(rest));
      else s.removeItem(STORAGE_KEY);
    } catch {
      /* ignore */
    }
  }

  /** Resend batches left over from a refresh/crash. Idempotent server-side. */
  static async resendPersisted(storage: TrackerOptions["storage"], send: TrackerOptions["send"]) {
    if (!storage) return;
    let all: TrackerBatch[] = [];
    try {
      all = JSON.parse(storage.getItem(STORAGE_KEY) ?? "[]");
    } catch {
      storage.removeItem(STORAGE_KEY);
      return;
    }
    const failed: TrackerBatch[] = [];
    for (const b of all) {
      const ok = await send(b, { keepalive: false }).catch(() => false);
      // 4xx (e.g. lost enrollment) is not retried forever: send() returns true for non-retryable codes.
      if (!ok) failed.push(b);
    }
    if (failed.length) storage.setItem(STORAGE_KEY, JSON.stringify(failed));
    else storage.removeItem(STORAGE_KEY);
  }

  /** Test helper. */
  peek() {
    return { events: [...this.events], segments: [...this.segments] };
  }
}

function round(n: number) {
  return Math.round(n * 100) / 100;
}
