"use client";

import { useState } from "react";

import { fmtDuration, type Interval } from "@/lib/learning-intel-admin-api";
import { cn } from "@/lib/utils";

type Seg = Interval & { kind: "covered" | "unobserved" | "replayed" };

/**
 * Renders stored interval data proportionally (not a decorative progress bar).
 * Physical left→right maps 0 → duration in both LTR and RTL (video time convention).
 */
export function CoverageTimeline({
  duration,
  covered,
  unobserved,
  replayed,
}: {
  duration: number;
  covered: Interval[];
  unobserved: Interval[];
  replayed: Interval[];
}) {
  const [active, setActive] = useState<Seg | null>(null);
  if (!duration || duration <= 0) {
    return <p className="text-[0.6875rem] text-muted-foreground">مدة الفيديو غير معروفة؛ لا يمكن رسم خط التغطية.</p>;
  }
  const pct = (n: number) => `${(Math.max(0, Math.min(duration, n)) / duration) * 100}%`;
  const width = (iv: Interval) => `${(Math.max(0, iv.end - iv.start) / duration) * 100}%`;
  const segs: Seg[] = [
    ...unobserved.map((i) => ({ ...i, kind: "unobserved" as const })),
    ...covered.map((i) => ({ ...i, kind: "covered" as const })),
  ];
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => f * duration);
  const label = (s: Seg) =>
    `${s.kind === "covered" ? "مقطع مُشاهَد" : s.kind === "replayed" ? "مقطع مُعاد" : "مقطع غير مرصود"}: ${fmtDuration(s.start)} – ${fmtDuration(s.end)} (${fmtDuration(s.end - s.start)})`;

  return (
    <div className="space-y-1.5" dir="ltr">
      <div className="relative h-5 w-full overflow-hidden rounded-md bg-muted ring-1 ring-border" role="group" aria-label="خط تغطية الفيديو">
        {segs.map((s, i) => (
          <button
            key={`${s.kind}-${i}`}
            type="button"
            className={cn(
              "absolute top-0 h-full transition-opacity focus-visible:z-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              s.kind === "covered" ? "bg-emerald-500 hover:bg-emerald-600" : "bg-amber-200/80 hover:bg-amber-300",
            )}
            style={{ left: pct(s.start), width: width(s) }}
            onMouseEnter={() => setActive(s)}
            onFocus={() => setActive(s)}
            onClick={() => setActive(s)}
            aria-label={label(s)}
            title={label(s)}
          />
        ))}
      </div>
      {replayed.length ? (
        <div className="relative h-1.5 w-full" aria-label="المقاطع المُعادة">
          {replayed.map((r, i) => (
            <button
              key={i}
              type="button"
              className="absolute top-0 h-full rounded-full bg-sky-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              style={{ left: pct(r.start), width: width(r) }}
              onMouseEnter={() => setActive({ ...r, kind: "replayed" })}
              onFocus={() => setActive({ ...r, kind: "replayed" })}
              aria-label={label({ ...r, kind: "replayed" })}
              title={label({ ...r, kind: "replayed" })}
            />
          ))}
        </div>
      ) : null}
      <div className="relative h-3.5 text-[0.625rem] tabular-nums text-muted-foreground">
        {ticks.map((t, i) => (
          <span key={i} className="absolute -translate-x-1/2 first:translate-x-0 last:-translate-x-full" style={{ left: pct(t) }}>
            {fmtDuration(t)}
          </span>
        ))}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 text-[0.6875rem]" dir="rtl">
        <div className="flex flex-wrap gap-3 text-muted-foreground">
          <Legend className="bg-emerald-500" label="مُشاهَد (مرصود من المتصفح)" />
          <Legend className="bg-amber-200" label="غير مرصود" />
          {replayed.length ? <Legend className="bg-sky-500" label="أُعيدت مشاهدته" /> : null}
        </div>
        <p className="min-h-[1rem] font-medium text-heading" aria-live="polite">
          {active ? label(active) : ""}
        </p>
      </div>
    </div>
  );
}

function Legend({ className, label }: { className: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1">
      <span className={cn("inline-block h-2.5 w-2.5 rounded-sm", className)} />
      {label}
    </span>
  );
}
