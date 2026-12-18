"use client";

import { Loader2, X } from "lucide-react";
import { useEffect, useId, useState } from "react";

import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  adminMessageForCertificateError,
  revokeCertificate,
  type AdminCertificateItem,
} from "@/lib/admin-certificate-api";
import { validateCertificateRevokeReason } from "@/lib/certificate-ui";

export function CertificateRevokeModal({
  open,
  certificate,
  onClose,
  onSuccess,
}: {
  open: boolean;
  certificate: AdminCertificateItem | null;
  onClose: () => void;
  onSuccess: (updated: AdminCertificateItem) => void;
}): React.ReactElement | null {
  const titleId = useId();
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setReason("");
    setError(null);
    setBusy(false);
  }, [open, certificate?.id]);

  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent): void {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open || !certificate) return null;

  async function confirm(): Promise<void> {
    if (!certificate) return;
    const reasonError = validateCertificateRevokeReason(reason);
    if (reasonError) {
      setError(reasonError);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const data = await revokeCertificate(certificate.id, {
        reason: reason.trim(),
      });
      onSuccess(data.certificate);
    } catch (e) {
      setError(adminMessageForCertificateError(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-[80] flex items-end justify-center bg-heading/50 p-3 sm:items-center"
      role="presentation"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        dir="rtl"
        className="max-h-[min(92vh,36rem)] w-full max-w-lg overflow-y-auto rounded-2xl border border-border bg-card p-4 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 id={titleId} className="text-sm font-bold text-heading">
              إلغاء الشهادة
            </h2>
            <p className="mt-1 text-[0.6875rem] text-muted-foreground">
              {certificate.certificateNumber} — {certificate.studentName}
            </p>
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

        <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50/80 px-2.5 py-2 text-xs text-amber-950">
          سيتم إلغاء هذه الشهادة ولن تظهر كفعّالة في صفحة التحقق العامة.
        </p>

        <div className="mt-3 space-y-1.5">
          <Label htmlFor="revoke-reason" className="text-xs">
            سبب الإلغاء
          </Label>
          <Textarea
            id="revoke-reason"
            value={reason}
            rows={4}
            placeholder="اكتب سبباً واضحاً لإلغاء الشهادة..."
            className="rounded-xl text-sm"
            onChange={(e) => setReason(e.target.value)}
          />
        </div>

        {error ? (
          <p className="mt-2 text-xs text-destructive">{error}</p>
        ) : null}

        <div className="mt-4 flex flex-wrap justify-end gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="rounded-xl"
            disabled={busy}
            onClick={onClose}
          >
            إلغاء
          </Button>
          <Button
            type="button"
            size="sm"
            className="rounded-xl"
            disabled={busy}
            onClick={() => void confirm()}
          >
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
            تأكيد إلغاء الشهادة
          </Button>
        </div>
      </div>
    </div>
  );
}
