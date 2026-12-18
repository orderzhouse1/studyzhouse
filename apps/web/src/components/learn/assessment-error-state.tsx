"use client";

import { AlertCircle } from "lucide-react";

import { cn } from "@/lib/utils";

export function AssessmentErrorState({
  message,
  className,
}: {
  message: string;
  className?: string;
}): React.ReactElement {
  return (
    <div
      className={cn(
        "flex items-start gap-2 rounded-xl border border-amber-200/90 bg-amber-50/70 px-3 py-2.5 text-xs text-amber-950",
        className,
      )}
      role="status"
    >
      <AlertCircle
        className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-700"
        aria-hidden
      />
      <p className="leading-relaxed">{message}</p>
    </div>
  );
}
