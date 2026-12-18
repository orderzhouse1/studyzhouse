"use client";

import { Loader2, X } from "lucide-react";
import { useEffect, useId, useState } from "react";

import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  adminMessageForAssessmentError,
  overrideAssessmentAttempt,
  type AdminOverrideAction,
} from "@/lib/admin-assessment-api";
import {
  adminOverrideActionLabelAr,
  adminOverrideWarningAr,
  validateAdminOverrideReason,
  type AdminOverrideActionUi,
} from "@/lib/admin-assessment-ui";

const ACTIONS: AdminOverrideActionUi[] = [
  "MARK_PASSED",
  "MARK_FAILED",
  "CANCEL_ATTEMPT",
  "MARK_COURSE_COMPLETED",
  "GRANT_EXTRA_ATTEMPT",
];

export function AssessmentOverrideModal({
  open,
  attemptId,
  studentLabel,
  onClose,
  onSuccess,
}: {
  open: boolean;
  attemptId: string | null;
  studentLabel?: string | null;
  onClose: () => void;
  onSuccess: () => void;
}): React.ReactElement | null {
  const titleId = useId();
  const [action, setAction] = useState<AdminOverrideActionUi>("MARK_PASSED");
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setAction("MARK_PASSED");
    setReason("");
    setNote("");
    setError(null);
    setSuccess(null);
  }, [open, attemptId]);

  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent): void {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open || !attemptId) return null;

  async function confirm(): Promise<void> {
    if (!attemptId) return;
    const id = attemptId;
    const reasonError = validateAdminOverrideReason(reason);
    if (reasonError) {
      setError(reasonError);
      return;
    }
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      await overrideAssessmentAttempt(id, {
        action: action as AdminOverrideAction,
        reason: reason.trim(),
        note: note.trim() || undefined,
      });
      setSuccess("تم تنفيذ الإجراء وتسجيله في سجل التدقيق.");
      onSuccess();
    } catch (e) {
      setError(adminMessageForAssessmentError(e));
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
        className="max-h-[min(92vh,40rem)] w-full max-w-lg overflow-y-auto rounded-2xl border border-border bg-card p-4 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 id={titleId} className="text-sm font-bold text-heading">
              إجراءات الأدمن
            </h2>
            {studentLabel ? (
              <p className="mt-0.5 text-[0.6875rem] text-muted-foreground">
                {studentLabel}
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

        <div className="mt-3 space-y-3">
          <div className="space-y-1.5">
            <Label className="text-xs">نوع الإجراء</Label>
            <div className="space-y-1.5">
              {ACTIONS.map((a) => (
                <label
                  key={a}
                  className="flex cursor-pointer items-start gap-2 rounded-xl border border-border/70 px-3 py-2 text-xs"
                >
                  <input
                    type="radio"
                    name="override-action"
                    className="mt-0.5 accent-[hsl(var(--primary))]"
                    checked={action === a}
                    onChange={() => setAction(a)}
                    disabled={busy}
                  />
                  <span>
                    <span className="font-semibold text-heading">
                      {adminOverrideActionLabelAr(a)}
                    </span>
                  </span>
                </label>
              ))}
            </div>
          </div>

          <div className="rounded-xl border border-amber-200 bg-amber-50/80 px-3 py-2 text-[0.6875rem] leading-relaxed text-amber-950">
            <p className="font-semibold">تحذير</p>
            <p className="mt-1">{adminOverrideWarningAr(action)}</p>
            <p className="mt-1 text-amber-900/80">
              الملخص: {adminOverrideActionLabelAr(action)}
            </p>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="override-reason">سبب الإجراء</Label>
            <Textarea
              id="override-reason"
              value={reason}
              disabled={busy}
              placeholder="اكتب سببًا واضحًا لهذا الإجراء الإداري..."
              className="min-h-[90px] rounded-xl text-sm"
              onChange={(e) => setReason(e.target.value)}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="override-note">ملاحظة اختيارية</Label>
            <Textarea
              id="override-note"
              value={note}
              disabled={busy}
              className="min-h-[60px] rounded-xl text-sm"
              onChange={(e) => setNote(e.target.value)}
            />
          </div>

          {error ? (
            <p className="text-xs text-destructive">{error}</p>
          ) : null}
          {success ? (
            <p className="text-xs text-emerald-700">{success}</p>
          ) : null}

          <div className="flex flex-wrap justify-end gap-2 pt-1">
            <Button
              type="button"
              size="sm"
              variant="outline"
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
              {busy ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : null}
              تأكيد الإجراء
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
