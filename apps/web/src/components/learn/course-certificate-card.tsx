"use client";

import { Award, Download, ExternalLink, Loader2 } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

import { CertificateStatusBadge } from "@/components/certificates/certificate-status-badge";
import { Button } from "@/components/ui/button";
import {
  canStudentDownloadCertificatePdf,
  certificatePdfFileName,
  certificateVerificationHref,
  downloadCertificatePdfBlob,
  formatCertificateDate,
  resolveCourseCertificateUiState,
  studentCertificatePdfDisabledReason,
  studentCertificatePdfDownloadPath,
} from "@/lib/certificate-ui";
import {
  CERTIFICATE_SCHEMA_NOT_READY_SOFT_MESSAGE,
  getCourseCertificate,
  isCertificateSchemaNotReadyError,
  issueCourseCertificate,
  studentMessageForCertificateError,
  type StudentCertificateItem,
} from "@/lib/student-certificate-api";
import { StudentApiError } from "@/lib/student-client-api";

export function CourseCertificateCard({
  courseId,
  progressPercent,
}: {
  courseId: string;
  /** Optional learn-page progress hint for issue CTA when no cert yet. */
  progressPercent?: number;
}): React.ReactElement | null {
  const [certificate, setCertificate] = useState<StudentCertificateItem | null>(
    null,
  );
  const [loading, setLoading] = useState(true);
  const [issuing, setIssuing] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [apiCode, setApiCode] = useState<string | null>(null);
  const [schemaUnavailable, setSchemaUnavailable] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async (): Promise<void> => {
    setLoading(true);
    setError(null);
    setSchemaUnavailable(false);
    setApiCode(null);
    try {
      const data = await getCourseCertificate(courseId);
      setCertificate(data.certificate);
    } catch (e) {
      setCertificate(null);
      if (isCertificateSchemaNotReadyError(e)) {
        setSchemaUnavailable(true);
        return;
      }
      if (e instanceof StudentApiError && e.code) {
        setApiCode(e.code);
        return;
      }
      setError(studentMessageForCertificateError(e));
    } finally {
      setLoading(false);
    }
  }, [courseId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function onIssue(): Promise<void> {
    setIssuing(true);
    setError(null);
    setNotice(null);
    try {
      const data = await issueCourseCertificate(courseId);
      setCertificate(data.certificate);
      setApiCode(null);
      setNotice(
        data.created ? "تم إصدار الشهادة بنجاح." : "الشهادة موجودة مسبقاً.",
      );
    } catch (e) {
      if (isCertificateSchemaNotReadyError(e)) {
        setSchemaUnavailable(true);
        return;
      }
      if (e instanceof StudentApiError && e.code) {
        setApiCode(e.code);
      }
      setError(studentMessageForCertificateError(e));
    } finally {
      setIssuing(false);
    }
  }

  async function onDownloadPdf(): Promise<void> {
    if (!certificate || !canStudentDownloadCertificatePdf(certificate.status)) {
      return;
    }
    setDownloading(true);
    setError(null);
    try {
      await downloadCertificatePdfBlob(
        studentCertificatePdfDownloadPath(certificate.id),
        certificatePdfFileName(certificate.certificateNumber),
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "تعذّر تحميل ملف الشهادة.");
    } finally {
      setDownloading(false);
    }
  }

  if (schemaUnavailable) {
    return (
      <div className="rounded-2xl border border-amber-200/80 bg-amber-50/60 p-4 text-xs text-amber-950">
        {CERTIFICATE_SCHEMA_NOT_READY_SOFT_MESSAGE}
      </div>
    );
  }

  if (loading) {
    return (
      <div className="flex items-center gap-2 rounded-2xl border border-border/80 bg-card p-4 text-xs text-muted-foreground">
        <Loader2 className="h-3.5 w-3.5 animate-spin" />
        جارٍ التحقق من الشهادة…
      </div>
    );
  }

  const uiState = resolveCourseCertificateUiState({
    hasCertificate: Boolean(certificate),
    apiCode,
    progressPercent,
    softError: Boolean(error && !certificate && !apiCode),
  });

  if (uiState === "hidden") {
    return null;
  }

  const isReadyToIssue = uiState === "ready_to_issue";
  const showIssueButton =
    isReadyToIssue ||
    (uiState === "not_completed" && (progressPercent ?? 0) >= 100);

  const canDownload = certificate
    ? canStudentDownloadCertificatePdf(certificate.status)
    : false;
  const downloadDisabledReason = certificate
    ? studentCertificatePdfDisabledReason(certificate.status)
    : null;

  return (
    <div className="w-full rounded-2xl border border-primary/20 bg-primary/[0.03] p-4 shadow-sm ring-1 ring-primary/10">
      <div className="flex items-start gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
          <Award className="h-5 w-5" aria-hidden />
        </div>
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-bold text-heading">
            شهادة إتمام الكورس
          </h3>

          {uiState === "not_completed" ? (
            <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
              ستظهر الشهادة بعد إكمال متطلبات الكورس.
            </p>
          ) : null}

          {uiState === "requirements_pending" ? (
            <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
              يجب اجتياز الاختبار النهائي قبل إصدار الشهادة.
            </p>
          ) : null}

          {showIssueButton ? (
            <div className="mt-2 space-y-2">
              {isReadyToIssue ? (
                <p className="text-xs leading-relaxed text-muted-foreground">
                  أكملت الكورس ويمكنك إصدار الشهادة الآن.
                </p>
              ) : null}
              <Button
                type="button"
                size="sm"
                className="rounded-xl"
                disabled={issuing}
                onClick={() => void onIssue()}
              >
                {issuing ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : null}
                إصدار الشهادة
              </Button>
            </div>
          ) : null}

          {certificate ? (
            <div className="mt-2 space-y-1.5 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <CertificateStatusBadge status={certificate.status} />
              </div>
              <p className="text-muted-foreground">
                رقم الشهادة:{" "}
                <span className="font-mono text-heading/80">
                  {certificate.certificateNumber}
                </span>
              </p>
              <p className="text-muted-foreground">
                تاريخ الإصدار: {formatCertificateDate(certificate.issuedAt)}
              </p>
              <div className="flex flex-wrap gap-2 pt-1">
                <Button
                  asChild
                  size="sm"
                  variant="outline"
                  className="rounded-xl"
                >
                  <Link
                    href={certificateVerificationHref(
                      certificate.verificationCode,
                    )}
                  >
                    فتح صفحة التحقق
                    <ExternalLink className="h-3.5 w-3.5" />
                  </Link>
                </Button>
                <Button
                  type="button"
                  size="sm"
                  className="rounded-xl"
                  disabled={!canDownload || downloading}
                  onClick={() => void onDownloadPdf()}
                >
                  {downloading ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Download className="h-3.5 w-3.5" />
                  )}
                  تحميل الشهادة PDF
                </Button>
              </div>
              {!canDownload && downloadDisabledReason ? (
                <p className="text-[0.625rem] text-muted-foreground">
                  {downloadDisabledReason}
                </p>
              ) : null}
            </div>
          ) : null}

          {notice ? (
            <p className="mt-2 text-[0.6875rem] text-emerald-700">{notice}</p>
          ) : null}
          {error ? (
            <p className="mt-2 text-[0.6875rem] text-destructive">{error}</p>
          ) : null}
        </div>
      </div>
    </div>
  );
}
