"use client";

import { Loader2, X } from "lucide-react";
import { useCallback, useEffect, useId, useState } from "react";

import {
  AssessmentAttemptPassedBadge,
  AssessmentAttemptStatusBadge,
} from "@/components/admin/assessments/assessment-attempt-status-badge";
import { Button } from "@/components/ui/button";
import {
  adminMessageForAssessmentError,
  getAssessmentAttemptDetail,
  isAssessmentSchemaNotReadyError,
  type AdminAssessmentAttemptDetail,
} from "@/lib/admin-assessment-api";
import {
  adminAssessmentScopeLabelAr,
  formatAdminDateTime,
} from "@/lib/admin-assessment-ui";
import { cn } from "@/lib/utils";

export function AssessmentAttemptDetailDrawer({
  open,
  attemptId,
  onClose,
  onOpenOverride,
  onSchemaNotReady,
}: {
  open: boolean;
  attemptId: string | null;
  onClose: () => void;
  onOpenOverride: () => void;
  onSchemaNotReady?: () => void;
}): React.ReactElement | null {
  const titleId = useId();
  const [detail, setDetail] = useState<AdminAssessmentAttemptDetail | null>(
    null,
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (): Promise<void> => {
    if (!attemptId) return;
    setLoading(true);
    setError(null);
    try {
      const data = await getAssessmentAttemptDetail(attemptId);
      setDetail(data);
    } catch (e) {
      setDetail(null);
      if (isAssessmentSchemaNotReadyError(e)) {
        onSchemaNotReady?.();
        setError(adminMessageForAssessmentError(e));
        return;
      }
      setError(adminMessageForAssessmentError(e));
    } finally {
      setLoading(false);
    }
  }, [attemptId, onSchemaNotReady]);

  useEffect(() => {
    if (!open || !attemptId) return;
    void load();
  }, [open, attemptId, load]);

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

  const answerByQuestion = new Map(
    (detail?.answers ?? []).map((a) => [a.questionId, a] as const),
  );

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
              تفاصيل المحاولة
            </h2>
            {detail ? (
              <p className="mt-0.5 text-[0.6875rem] text-muted-foreground">
                {detail.assessment.title}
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
                    label="النطاق"
                    value={adminAssessmentScopeLabelAr(detail.assessment.scope)}
                  />
                  <Item label="الطالب" value={detail.student.fullName} />
                  <Item label="البريد" value={detail.student.email} />
                  <Item
                    label="رقم المحاولة"
                    value={String(detail.attempt.attemptNumber)}
                  />
                  <div>
                    <dt className="text-muted-foreground">الحالة</dt>
                    <dd className="mt-0.5">
                      <AssessmentAttemptStatusBadge
                        status={detail.attempt.status}
                      />
                    </dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">النتيجة</dt>
                    <dd className="mt-0.5">
                      <AssessmentAttemptPassedBadge
                        passed={detail.attempt.passed}
                      />
                    </dd>
                  </div>
                  <Item
                    label="الدرجة"
                    value={
                      detail.attempt.score != null
                        ? `${detail.attempt.score}%`
                        : "—"
                    }
                  />
                  <Item
                    label="بدأ في"
                    value={formatAdminDateTime(detail.attempt.startedAt)}
                  />
                  <Item
                    label="سلّم في"
                    value={formatAdminDateTime(detail.attempt.submittedAt)}
                  />
                  <Item
                    label="ينتهي في"
                    value={formatAdminDateTime(detail.attempt.expiresAt)}
                  />
                </dl>

                {detail.assessment.scope === "COURSE_FINAL" ? (
                  <div className="rounded-lg border border-sky-200/80 bg-sky-50/70 px-2.5 py-2 text-[0.6875rem] text-sky-950">
                    <p className="font-semibold">تأثير الإكمال</p>
                    <p className="mt-1 leading-relaxed">
                      {detail.attempt.passed
                        ? "المحاولة ناجحة وقد تكون مرتبطة بإكمال التسجيل (مثلاً COURSE_FINAL_PASS أو ADMIN_OVERRIDE)."
                        : "المحاولة غير ناجحة حالياً؛ لن يُكمل الكورس بناءً عليها."}
                    </p>
                    <p className="mt-1 text-sky-900/80">
                      معرّف التسجيل: {detail.attempt.enrollmentId}
                    </p>
                  </div>
                ) : null}
              </section>

              <section className="space-y-2">
                <h3 className="text-sm font-bold text-heading">
                  الأسئلة والإجابات
                </h3>
                <p className="text-[0.6875rem] text-muted-foreground">
                  الإجابات الصحيحة ظاهرة للأدمن فقط في هذه الشاشة.
                </p>
                <ul className="space-y-3">
                  {detail.questions.map((q, idx) => {
                    const ans = answerByQuestion.get(q.id);
                    const selected = new Set(ans?.selectedChoiceIds ?? []);
                    const correct = new Set(ans?.correctChoiceIds ?? []);
                    return (
                      <li
                        key={q.id}
                        className="rounded-xl border border-border/70 bg-card p-3"
                      >
                        <p className="text-xs font-semibold text-heading">
                          {idx + 1}. {q.questionText}
                          <span className="ms-2 font-normal text-muted-foreground">
                            ({q.points} نقطة)
                          </span>
                        </p>
                        <ul className="mt-2 space-y-1">
                          {q.choices.map((c) => (
                            <li
                              key={c.id}
                              className={cn(
                                "rounded-lg px-2 py-1 text-[0.6875rem]",
                                correct.has(c.id) &&
                                  "bg-emerald-50 font-semibold text-emerald-900 ring-1 ring-emerald-200",
                                selected.has(c.id) &&
                                  !correct.has(c.id) &&
                                  "bg-amber-50 text-amber-950 ring-1 ring-amber-200",
                                selected.has(c.id) &&
                                  correct.has(c.id) &&
                                  "ring-2",
                                !selected.has(c.id) &&
                                  !correct.has(c.id) &&
                                  "bg-muted/30 text-muted-foreground",
                              )}
                            >
                              {c.choiceText}
                              {selected.has(c.id) ? " · اختيار الطالب" : null}
                              {correct.has(c.id) ? " · الصحيح" : null}
                            </li>
                          ))}
                        </ul>
                        <p className="mt-2 text-[0.6875rem] text-muted-foreground">
                          {ans?.isCorrect === true
                            ? "إجابة صحيحة"
                            : ans?.isCorrect === false
                              ? "إجابة غير صحيحة"
                              : "لم تُقيَّم بعد"}
                          {ans?.pointsAwarded != null
                            ? ` · نقاط ممنوحة: ${ans.pointsAwarded}`
                            : null}
                        </p>
                        {ans?.explanation || q.explanation ? (
                          <p className="mt-1 text-[0.6875rem] text-muted-foreground">
                            التفسير: {ans?.explanation ?? q.explanation}
                          </p>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              </section>

              <Button
                type="button"
                size="sm"
                className="rounded-xl"
                onClick={onOpenOverride}
              >
                إجراءات الأدمن
              </Button>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function Item({
  label,
  value,
}: {
  label: string;
  value: string;
}): React.ReactElement {
  return (
    <div>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 font-medium text-heading">{value}</dd>
    </div>
  );
}
