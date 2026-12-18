"use client";

import { Loader2, X } from "lucide-react";
import { useEffect, useId } from "react";

import { Button } from "@/components/ui/button";
import type { StudentAssessmentResult } from "@/lib/student-assessment-api";
import { resultHasAnswerReview } from "@/lib/student-assessment-ui";
import { cn } from "@/lib/utils";

export function AssessmentResultModal({
  open,
  onClose,
  loading,
  error,
  result,
}: {
  open: boolean;
  onClose: () => void;
  loading?: boolean;
  error?: string | null;
  result: StudentAssessmentResult | null;
}): React.ReactElement | null {
  const titleId = useId();

  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent): void {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const showReview = resultHasAnswerReview(result?.review);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-3 sm:items-center"
      role="presentation"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="max-h-[min(90vh,36rem)] w-full max-w-md overflow-y-auto rounded-2xl border border-border bg-card p-4 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-2">
          <h2 id={titleId} className="text-sm font-bold text-heading">
            نتيجة الاختبار
          </h2>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-8 w-8 shrink-0 p-0"
            onClick={onClose}
            aria-label="إغلاق"
          >
            <X className="h-4 w-4" />
          </Button>
        </div>

        {loading ? (
          <div className="flex items-center justify-center gap-2 py-10 text-xs text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
            جارٍ تحميل النتيجة…
          </div>
        ) : error ? (
          <p className="mt-3 text-xs text-destructive">{error}</p>
        ) : result ? (
          <div className="mt-3 space-y-3 text-xs">
            {result.resultPending ? (
              <p className="leading-relaxed text-muted-foreground">
                {result.message ?? "النتيجة غير متاحة بعد."}
              </p>
            ) : (
              <>
                <div className="grid grid-cols-2 gap-2">
                  <Stat
                    label="الدرجة"
                    value={
                      result.score != null ? `${result.score}%` : "—"
                    }
                  />
                  <Stat
                    label="النتيجة"
                    value={
                      result.passed === true
                        ? "ناجح"
                        : result.passed === false
                          ? "راسب"
                          : "—"
                    }
                    valueClassName={
                      result.passed === true
                        ? "text-emerald-700"
                        : result.passed === false
                          ? "text-destructive"
                          : undefined
                    }
                  />
                  <Stat
                    label="درجة النجاح"
                    value={`${result.passingScore}%`}
                  />
                  <Stat
                    label="محاولات متبقية"
                    value={String(result.attemptsRemaining)}
                  />
                </div>
                <p className="text-[0.6875rem] text-muted-foreground">
                  المحاولات المستخدمة: {result.attemptsUsed}
                  {result.canRetry ? " · يمكنك إعادة المحاولة." : null}
                </p>
              </>
            )}

            {showReview && result.review ? (
              <div className="space-y-2 border-t border-border/70 pt-3">
                <p className="text-[0.6875rem] font-semibold text-heading">
                  مراجعة الإجابات
                </p>
                <ul className="space-y-2">
                  {result.review.questions.map((q) => (
                    <li
                      key={q.id}
                      className="rounded-lg border border-border/70 bg-muted/30 px-2.5 py-2"
                    >
                      <p className="font-medium text-heading">
                        {q.questionText}
                      </p>
                      <p className="mt-1 text-[0.6875rem] text-muted-foreground">
                        {q.isCorrect === true
                          ? "إجابتك صحيحة"
                          : q.isCorrect === false
                            ? "إجابتك غير صحيحة"
                            : "لم تُقيَّم بعد"}
                        {q.pointsAwarded != null
                          ? ` · ${q.pointsAwarded}/${q.points} نقطة`
                          : null}
                      </p>
                      {q.explanation ? (
                        <p className="mt-1 text-[0.6875rem] text-muted-foreground">
                          {q.explanation}
                        </p>
                      ) : null}
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <p className="text-[0.625rem] leading-relaxed text-muted-foreground">
                لا تُعرض الإجابات الصحيحة هنا إلا إذا سمحت إعدادات الاختبار
                بمراجعة الإجابات.
              </p>
            )}
          </div>
        ) : (
          <p className="mt-3 text-xs text-muted-foreground">لا توجد نتيجة.</p>
        )}

        <div className="mt-4 flex justify-end">
          <Button type="button" size="sm" variant="outline" onClick={onClose}>
            إغلاق
          </Button>
        </div>
      </div>
    </div>
  );
}

function Stat({
  label,
  value,
  valueClassName,
}: {
  label: string;
  value: string;
  valueClassName?: string;
}): React.ReactElement {
  return (
    <div className="rounded-lg border border-border/70 bg-muted/20 px-2.5 py-2">
      <p className="text-[0.625rem] text-muted-foreground">{label}</p>
      <p
        className={cn(
          "mt-0.5 text-sm font-bold tabular-nums text-heading",
          valueClassName,
        )}
      >
        {value}
      </p>
    </div>
  );
}
