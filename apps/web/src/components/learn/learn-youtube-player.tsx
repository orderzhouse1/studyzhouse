"use client";

import { useEffect, useRef } from "react";

import { PlaybackTracker, type TrackerBatch } from "@/lib/playback-tracker";

/* Minimal typing of the official YouTube IFrame Player API. */
type YTPlayer = {
  getCurrentTime(): number;
  getDuration(): number;
  getPlaybackRate(): number;
  seekTo(seconds: number, allowSeekAhead: boolean): void;
  destroy(): void;
};
type YTNamespace = {
  Player: new (
    el: HTMLElement,
    opts: {
      videoId: string;
      host?: string;
      playerVars?: Record<string, string | number>;
      events?: {
        onReady?: (e: { target: YTPlayer }) => void;
        onStateChange?: (e: { data: number }) => void;
        onPlaybackRateChange?: (e: { data: number }) => void;
      };
    },
  ) => YTPlayer;
};
declare global {
  interface Window {
    YT?: YTNamespace;
    onYouTubeIframeAPIReady?: () => void;
  }
}

let apiPromise: Promise<YTNamespace> | null = null;
function loadYouTubeApi(): Promise<YTNamespace> {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (apiPromise) return apiPromise;
  apiPromise = new Promise((resolve, reject) => {
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      prev?.();
      if (window.YT) resolve(window.YT);
    };
    const s = document.createElement("script");
    s.src = "https://www.youtube.com/iframe_api";
    s.async = true;
    s.onerror = () => {
      apiPromise = null;
      reject(new Error("YouTube API failed to load"));
    };
    document.head.appendChild(s);
  });
  return apiPromise;
}

async function sendTelemetry(batch: TrackerBatch, opts: { keepalive: boolean }): Promise<boolean> {
  try {
    const res = await fetch("/api/v1/student/telemetry/playback", {
      method: "POST",
      credentials: "include",
      keepalive: opts.keepalive,
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(batch),
    });
    // Retry only transient failures; 4xx (e.g. no longer enrolled) is dropped.
    if (res.ok) return true;
    return res.status !== 429 && res.status < 500;
  } catch {
    return false;
  }
}

const storage = () => {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
};

export function LearnYoutubePlayer({
  videoId,
  title,
  startSeconds,
  lessonId,
}: {
  videoId: string;
  title: string;
  /** Jump target (e.g. from notes). Applied with seekTo, no reload. */
  startSeconds?: number | null;
  /** When provided, browser-observed playback telemetry is recorded for this lesson. */
  lessonId?: string;
}): React.ReactElement {
  const hostRef = useRef<HTMLDivElement>(null);
  const playerRef = useRef<YTPlayer | null>(null);
  const readyRef = useRef(false);
  const pendingSeek = useRef<number | null>(startSeconds ?? null);

  useEffect(() => {
    let cancelled = false;
    let tracker: PlaybackTracker | null = null;
    let interval: ReturnType<typeof setInterval> | null = null;
    const host = hostRef.current;
    const mount = document.createElement("div");
    host?.appendChild(mount);

    const onVisibility = () => tracker?.onVisibilityChange();
    const onPageHide = () => tracker?.onExit();

    void PlaybackTracker.resendPersisted(storage(), sendTelemetry);

    loadYouTubeApi()
      .then((YT) => {
        if (cancelled) return;
        const initialStart = pendingSeek.current && pendingSeek.current > 0 ? Math.floor(pendingSeek.current) : 0;
        pendingSeek.current = null;
        playerRef.current = new YT.Player(mount, {
          videoId,
          host: "https://www.youtube.com",
          playerVars: { rel: 0, playsinline: 1, enablejsapi: 1, origin: window.location.origin, ...(initialStart ? { start: initialStart } : {}) },
          events: {
            onReady: (e) => {
              readyRef.current = true;
              const iframe = host?.querySelector("iframe");
              iframe?.setAttribute("title", title);
              iframe?.setAttribute("allow", "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture");
              iframe?.setAttribute("allowfullscreen", "");
              if (lessonId) {
                tracker = new PlaybackTracker({
                  lessonId,
                  videoId,
                  probe: e.target,
                  send: sendTelemetry,
                  storage: storage(),
                  isHidden: () => document.visibilityState === "hidden",
                });
                interval = setInterval(() => tracker?.tick(), 1000);
                document.addEventListener("visibilitychange", onVisibility);
                window.addEventListener("pagehide", onPageHide);
              }
              if (pendingSeek.current != null) {
                e.target.seekTo(pendingSeek.current, true);
                pendingSeek.current = null;
              }
            },
            onStateChange: (e) => tracker?.onStateChange(e.data),
            onPlaybackRateChange: (e) => tracker?.onRateChange(e.data),
          },
        });
      })
      .catch(() => {
        // Fallback: plain embed (no telemetry) so playback never breaks.
        if (cancelled || !host) return;
        const f = document.createElement("iframe");
        f.src = `https://www.youtube.com/embed/${encodeURIComponent(videoId)}?rel=0`;
        f.title = title;
        f.allow = "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture";
        f.allowFullscreen = true;
        mount.replaceWith(f);
      });

    return () => {
      cancelled = true;
      if (interval) clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", onPageHide);
      tracker?.onExit(); // lesson switch / route change is an observed exit
      readyRef.current = false;
      try {
        playerRef.current?.destroy();
      } catch {
        /* already gone */
      }
      playerRef.current = null;
      if (host) host.innerHTML = "";
    };
    // Re-create only when the video or lesson changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [videoId, lessonId]);

  useEffect(() => {
    if (startSeconds == null) return;
    if (readyRef.current && playerRef.current) playerRef.current.seekTo(Math.max(0, startSeconds), true);
    else pendingSeek.current = startSeconds;
  }, [startSeconds]);

  return (
    <div className="mx-auto w-full max-w-2xl">
      <div
        ref={hostRef}
        className="aspect-video w-full overflow-hidden rounded-lg bg-heading [&>div]:h-full [&>div]:w-full [&_iframe]:h-full [&_iframe]:w-full"
      />
    </div>
  );
}
