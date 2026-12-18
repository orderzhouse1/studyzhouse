"use client";

import {
  adminAttemptPassedLabelAr,
  adminAttemptStatusLabelAr,
} from "@/lib/admin-assessment-ui";
import { cn } from "@/lib/utils";

export function AssessmentAttemptStatusBadge({
  status,
  className,
}: {
  status: string;
  className?: string;
}): React.ReactElement {
  const tone =
    status === "PASSED"
      ? "bg-emerald-50 text-emerald-800 ring-emerald-200"
      : status === "FAILED" || status === "CANCELLED"
        ? "bg-red-50 text-red-800 ring-red-200"
        : status === "IN_PROGRESS"
          ? "bg-sky-50 text-sky-900 ring-sky-200"
          : status === "EXPIRED"
            ? "bg-amber-50 text-amber-900 ring-amber-200"
            : "bg-muted text-muted-foreground ring-border";

  return (
    <span
      className={cn(
        "inline-flex rounded-full px-2 py-0.5 text-[0.6875rem] font-semibold ring-1",
        tone,
        className,
      )}
    >
      {adminAttemptStatusLabelAr(status)}
    </span>
  );
}

export function AssessmentAttemptPassedBadge({
  passed,
  className,
}: {
  passed: boolean | null | undefined;
  className?: string;
}): React.ReactElement {
  const tone =
    passed === true
      ? "bg-emerald-50 text-emerald-800 ring-emerald-200"
      : passed === false
        ? "bg-red-50 text-red-800 ring-red-200"
        : "bg-muted text-muted-foreground ring-border";

  return (
    <span
      className={cn(
        "inline-flex rounded-full px-2 py-0.5 text-[0.6875rem] font-semibold ring-1",
        tone,
        className,
      )}
    >
      {adminAttemptPassedLabelAr(passed)}
    </span>
  );
}
