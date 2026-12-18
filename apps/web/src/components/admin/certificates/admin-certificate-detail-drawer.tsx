"use client";

import { Download, Loader2, X } from "lucide-react";
import { useCallback, useEffect, useId, useState } from "react";

import { CertificateStatusBadge } from "@/components/certificates/certificate-status-badge";
import { Button } from "@/components/ui/button";
import {
  adminMessageForCertificateError,
  getAdminCertificate,
  isCertificateSchemaNotReadyError,
  type AdminCertificateItem,
} from "@/lib/admin-certificate-api";
import {
  adminCertificatePdfDownloadPath,
  certificatePdfFileName,
  completionSourceLabelAr,
  downloadCertificatePdfBlob,
  formatCertificateDate,
} from "@/lib/certificate-ui";

function Item({
  label,
  value,
}: {
  label: string;
  value: React.ReactNode;
}): React.ReactElement {
  return (
    <div>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 font-medium text-heading">{value}</dd>
    </div>
  );
}

export function AdminCertificateDetailDrawer({
  open,
  certificateId,
  onClose,
  onRevoke,
  onSchemaNotReady,
  onUpdated,
}: {
  open: boolean;
  certificateId: string | null;
  onClose: () => void;
  onRevoke: (item: AdminCertificateItem) => void;
  onSchemaNotReady?: () => void;
  onUpdated?: (item: AdminCertificateItem) => void;
}): React.ReactElement | null {
  const titleId = useId();
  const [detail, setDetail] = useState<AdminCertificateItem | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [downloading, setDownloading] = useState(false);

  const load = useCallback(async (): Promise<void> => {
    if (!certificateId) return;
    setLoading(true);
    setError(null);
    try {
      const data = await getAdminCertificate(certificateId);
      setDetail(data.certificate);
      onUpdated?.(data.certificate);
    } catch (e) {
      setDetail(null);
      if (isCertificateSchemaNotReadyError(e)) {
        onSchemaNotReady?.();
        setError(adminMessageForCertificateError(e));
        return;
      }
      setError(adminMessageForCertificateError(e));
    } finally {
      setLoading(false);
    }
  }, [certificateId, onSchemaNotReady, onUpdated]);

  useEffect(() => {
    if (!open || !certificateId) return;
    void load();
  }, [open, certificateId, load]);

  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent): void {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[75] flex justify-end bg-heading/40 backdrop-blur-[1px]"
      role="presentation"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        dir="rtl"
        className="flex h-full w-full max-w-xl flex-col overflow-hidden border-s border-border bg-card shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-2 border-b border-border/80 px-4 py-3">
          <div>
            <h2 id={titleId} className="text-sm font-bold text-heading">
              تفاصيل الشهادة
            </h2>
            {detail ? (
              <p className="mt-0.5 text-[0.6875rem] text-muted-foreground">
                {detail.certificateNumber}
              </p>
            ) : null}
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-8 w-8 p-0"
            onClick={onClose}
            aria-label="إغلاق"
          >
            <X className="h-4 w-4" />
          </Button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto px-4 py-4">
          {loading ? (
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
              جارٍ التحميل…
            </p>
          ) : null}
          {error ? <p className="text-xs text-destructive">{error}</p> : null}

          {detail ? (
            <>
              <section className="space-y-2 rounded-xl border border-border/70 bg-muted/20 p-3 text-xs">
                <dl className="grid gap-2 sm:grid-cols-2">
                  <Item
                    label="رقم الشهادة"
                    value={
                      <span className="font-mono">
                        {detail.certificateNumber}
                      </span>
                    }
                  />
                  <Item
                    label="رمز التحقق"
                    value={
                      <span className="font-mono" dir="ltr">
                        {detail.verificationCode}
                      </span>
                    }
                  />
                  <div>
                    <dt className="text-muted-foreground">الحالة</dt>
                    <dd className="mt-0.5">
                      <CertificateStatusBadge status={detail.status} />
                    </dd>
                  </div>
                  <Item label="الطالب" value={detail.studentName} />
                  {detail.studentEmail ? (
                    <Item label="البريد" value={detail.studentEmail} />
                  ) : null}
                  <Item label="الكورس" value={detail.courseTitle} />
                  <Item
                    label="تاريخ الإصدار"
                    value={formatCertificateDate(detail.issuedAt)}
                  />
                  <Item
                    label="تاريخ الإلغاء"
                    value={formatCertificateDate(detail.revokedAt)}
                  />
                  {detail.revokedReason ? (
                    <Item label="سبب الإلغاء" value={detail.revokedReason} />
                  ) : null}
                  <Item
                    label="مصدر الإكمال"
                    value={
                      completionSourceLabelAr(detail.completionSource) ?? "—"
                    }
                  />
                  <Item
                    label="الدرجة النهائية"
                    value={
                      detail.finalScore != null ? `${detail.finalScore}%` : "—"
                    }
                  />
                  {detail.assessmentAttemptId ? (
                    <Item
                      label="معرّف محاولة التقييم"
                      value={
                        <span className="font-mono text-[0.6875rem]">
                          {detail.assessmentAttemptId}
                        </span>
                      }
                    />
                  ) : null}
                </dl>
              </section>

              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="rounded-xl"
                  disabled={downloading}
                  onClick={() => {
                    if (!detail) return;
                    setDownloading(true);
                    setError(null);
                    void downloadCertificatePdfBlob(
                      adminCertificatePdfDownloadPath(detail.id),
                      certificatePdfFileName(detail.certificateNumber),
                    )
                      .catch((e) => {
                        setError(
                          e instanceof Error
                            ? e.message
                            : "تعذّر تحميل ملف الشهادة.",
                        );
                      })
                      .finally(() => setDownloading(false));
                  }}
                >
                  {downloading ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Download className="h-3.5 w-3.5" />
                  )}
                  تحميل PDF
                </Button>
                {detail.status === "ACTIVE" ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="rounded-xl text-destructive"
                    onClick={() => onRevoke(detail)}
                  >
                    إلغاء الشهادة
                  </Button>
                ) : null}
              </div>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}
