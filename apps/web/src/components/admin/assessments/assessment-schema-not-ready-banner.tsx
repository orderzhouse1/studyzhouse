"use client";

import { AlertTriangle } from "lucide-react";

import { ASSESSMENT_SCHEMA_NOT_READY_ADMIN_MESSAGE } from "@/lib/admin-assessment-api";
import { cn } from "@/lib/utils";

export function AssessmentSchemaNotReadyBanner({
  message = ASSESSMENT_SCHEMA_NOT_READY_ADMIN_MESSAGE,
  className,
}: {
  message?: string;
  className?: string;
}): React.ReactElement {
  return (
    <div
      role="status"
      className={cn(
        "flex items-start gap-2 rounded-xl border border-amber-300/80 bg-amber-50 px-3.5 py-3 text-sm text-amber-950",
        className,
      )}
    >
      <AlertTriangle
        className="mt-0.5 h-4 w-4 shrink-0 text-amber-700"
        aria-hidden
      />
      <p className="leading-relaxed">{message}</p>
    </div>
  );
}
