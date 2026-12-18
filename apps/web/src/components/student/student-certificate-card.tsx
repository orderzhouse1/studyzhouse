"use client";

import { Award, Download, ExternalLink, Loader2 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { CertificateStatusBadge } from "@/components/certificates/certificate-status-badge";
import { Button } from "@/components/ui/button";
import type { StudentCertificateItem } from "@/lib/student-certificate-api";
import {
  canStudentDownloadCertificatePdf,
  certificatePdfFileName,
  certificateVerificationHref,
  downloadCertificatePdfBlob,
  formatCertificateDate,
  studentCertificatePdfDisabledReason,
  studentCertificatePdfDownloadPath,
} from "@/lib/certificate-ui";

export function StudentCertificateCard({
  certificate,
}: {
  certificate: StudentCertificateItem;
}): React.ReactElement {
  const verifyHref = certificateVerificationHref(certificate.verificationCode);
  const canDownload = canStudentDownloadCertificatePdf(certificate.status);
  const disabledReason = studentCertificatePdfDisabledReason(
    certificate.status,
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onDownload(): Promise<void> {
    if (!canDownload) return;
    setBusy(true);
    setError(null);
    try {
      await downloadCertificatePdfBlob(
        studentCertificatePdfDownloadPath(certificate.id),
        certificatePdfFileName(certificate.certificateNumber),
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "تعذّر تحميل ملف الشهادة.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <article className="rounded-2xl border border-border/80 bg-card p-4 shadow-sm ring-1 ring-border/50">
      <div className="flex items-start gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
          <Award className="h-5 w-5" aria-hidden />
        </div>
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-bold text-heading">
              {certificate.courseTitle}
            </h3>
            <CertificateStatusBadge status={certificate.status} />
          </div>
          <p className="text-[0.6875rem] text-muted-foreground">
            رقم الشهادة:{" "}
            <span className="font-mono text-heading/80">
              {certificate.certificateNumber}
            </span>
          </p>
          <p className="text-[0.6875rem] text-muted-foreground">
            تاريخ الإصدار: {formatCertificateDate(certificate.issuedAt)}
          </p>
          {certificate.finalScore != null ? (
            <p className="text-[0.6875rem] text-muted-foreground">
              الدرجة النهائية: {certificate.finalScore}%
            </p>
          ) : null}
          <div className="flex flex-wrap gap-2 pt-1">
            <Button asChild size="sm" variant="outline" className="rounded-xl">
              <Link href={verifyHref}>
                فتح صفحة التحقق
                <ExternalLink className="h-3.5 w-3.5" aria-hidden />
              </Link>
            </Button>
            <Button
              type="button"
              size="sm"
              className="rounded-xl"
              disabled={!canDownload || busy}
              onClick={() => void onDownload()}
            >
              {busy ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
              ) : (
                <Download className="h-3.5 w-3.5" aria-hidden />
              )}
              تحميل الشهادة PDF
            </Button>
          </div>
          {!canDownload && disabledReason ? (
            <p className="text-[0.625rem] text-muted-foreground">
              {disabledReason}
            </p>
          ) : null}
          {error ? (
            <p className="text-[0.6875rem] text-destructive">{error}</p>
          ) : null}
        </div>
      </div>
    </article>
  );
}
