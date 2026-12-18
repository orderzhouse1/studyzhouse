"use client";

import { certificateStatusLabelAr } from "@/lib/certificate-ui";
import { cn } from "@/lib/utils";

export function CertificateStatusBadge({
  status,
  className,
}: {
  status: string;
  className?: string;
}): React.ReactElement {
  const tone =
    status === "ACTIVE"
      ? "bg-emerald-50 text-emerald-800 ring-emerald-200"
      : status === "REVOKED"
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
      {certificateStatusLabelAr(status)}
    </span>
  );
}
