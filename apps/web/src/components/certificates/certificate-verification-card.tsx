"use client";

import { Award, CheckCircle2, XCircle } from "lucide-react";

import { CertificateStatusBadge } from "@/components/certificates/certificate-status-badge";
import {
  formatCertificateDate,
  PUBLIC_VERIFICATION_MESSAGES,
} from "@/lib/certificate-ui";
import type { PublicCertificateVerification } from "@/lib/public-certificate-api";
import { cn } from "@/lib/utils";

export function CertificateVerificationCard({
  data,
  variant,
}: {
  data: PublicCertificateVerification;
  variant: "active" | "revoked";
}): React.ReactElement {
  const isActive = variant === "active";

  return (
    <article
      className={cn(
        "rounded-2xl border bg-card p-5 shadow-sm ring-1 sm:p-6",
        isActive
          ? "border-emerald-200/80 ring-emerald-100"
          : "border-red-200/80 ring-red-100",
      )}
    >
      <div className="flex items-start gap-3">
        <div
          className={cn(
            "flex h-11 w-11 shrink-0 items-center justify-center rounded-xl",
            isActive
              ? "bg-emerald-50 text-emerald-700"
              : "bg-red-50 text-red-700",
          )}
        >
          {isActive ? (
            <CheckCircle2 className="h-5 w-5" aria-hidden />
          ) : (
            <XCircle className="h-5 w-5" aria-hidden />
          )}
        </div>
        <div className="min-w-0 flex-1 space-y-3">
          <div>
            <h2 className="text-lg font-bold text-heading">
              {isActive
                ? PUBLIC_VERIFICATION_MESSAGES.active
                : PUBLIC_VERIFICATION_MESSAGES.revoked}
            </h2>
            {data.status ? (
              <div className="mt-1.5">
                <CertificateStatusBadge status={data.status} />
              </div>
            ) : null}
          </div>

          <dl className="grid gap-2 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-[0.6875rem] text-muted-foreground">
                اسم الطالب
              </dt>
              <dd className="font-medium text-heading">
                {data.studentName ?? "—"}
              </dd>
            </div>
            <div>
              <dt className="text-[0.6875rem] text-muted-foreground">الكورس</dt>
              <dd className="font-medium text-heading">
                {data.courseTitle ?? "—"}
              </dd>
            </div>
            {data.certificateNumber ? (
              <div>
                <dt className="text-[0.6875rem] text-muted-foreground">
                  رقم الشهادة
                </dt>
                <dd className="font-mono text-sm text-heading">
                  {data.certificateNumber}
                </dd>
              </div>
            ) : null}
            <div>
              <dt className="text-[0.6875rem] text-muted-foreground">
                تاريخ الإصدار
              </dt>
              <dd className="text-heading">
                {formatCertificateDate(data.issuedAt)}
              </dd>
            </div>
            {variant === "revoked" && data.revokedAt ? (
              <div>
                <dt className="text-[0.6875rem] text-muted-foreground">
                  تاريخ الإلغاء
                </dt>
                <dd className="text-heading">
                  {formatCertificateDate(data.revokedAt)}
                </dd>
              </div>
            ) : null}
          </dl>
        </div>
      </div>
    </article>
  );
}

export function CertificateVerificationEmpty({
  title,
  description,
}: {
  title: string;
  description?: string;
}): React.ReactElement {
  return (
    <div className="rounded-2xl border border-dashed border-border/80 bg-card px-4 py-10 text-center">
      <Award className="mx-auto h-8 w-8 text-muted-foreground/40" />
      <p className="mt-3 text-sm font-medium text-heading">{title}</p>
      {description ? (
        <p className="mt-1 text-xs text-muted-foreground">{description}</p>
      ) : null}
    </div>
  );
}
