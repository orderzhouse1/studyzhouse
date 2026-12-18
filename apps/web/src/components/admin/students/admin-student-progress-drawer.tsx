"use client";

import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Loader2,
  Lock,
  RotateCcw,
  Unlock,
  X,
} from "lucide-react";
import { useCallback, useEffect, useId, useMemo, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  completeRemainingLessons,
  eligibilityLabelAr,
  fetchEnrollmentProgressControl,
  grantFinalAssessmentAccess,
  markLessonComplete,
  progressApiErrorMessage,
  revokeFinalAssessmentAccess,
  revertAdminLessonCompletion,
  type EnrollmentProgressControl,
} from "@/lib/admin-student-progress-api";

type ConfirmKind =
  | "complete_all"
  | "grant_override"
  | "revoke_override"
  | "complete_lesson"
  | "revert_lesson"
  | null;

export function AdminStudentProgressDrawer({
  open,
  studentId,
  enrollmentId,
  courseTitle,
  onClose,
  onChanged,
}: {
  open: boolean;
  studentId: string;
  enrollmentId: string;
  courseTitle: string;
  onClose: () => void;
  onChanged: () => void;
}): React.ReactElement | null {
  const titleId = useId();
  const [data, setData] = useState<EnrollmentProgressControl | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [lessonsOpen, setLessonsOpen] = useState(false);
  const [confirm, setConfirm] = useState<ConfirmKind>(null);
  const [lessonId, setLessonId] = useState<string | null>(null);
  const [reason, setReason] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const next = await fetchEnrollmentProgressControl(studentId, enrollmentId);
      setData(next);
    } catch (e) {
      setError(progressApiErrorMessage(e));
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [studentId, enrollmentId]);

  useEffect(() => {
    if (!open) return;
    setSearch("");
    setLessonsOpen(false);
    setConfirm(null);
    setReason("");
    void load();
  }, [open, load]);

  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent): void {
      if (e.key === "Escape") {
        if (confirm) setConfirm(null);
        else onClose();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose, confirm]);

  const filteredLessons = useMemo(() => {
    if (!data) return [];
    const q = search.trim().toLowerCase();
    if (!q) return data.lessons;
    return data.lessons.filter(
      (l) =>
        l.title.toLowerCase().includes(q) ||
        (l.sectionTitle ?? "").toLowerCase().includes(q),
    );
  }, [data, search]);

  async function runAction(): Promise<void> {
    if (!confirm || reason.trim().length < 5) {
      setError("اكتب سبباً واضحاً (5 أحرف على الأقل).");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      let next: EnrollmentProgressControl;
      if (confirm === "complete_all") {
        next = await completeRemainingLessons(studentId, enrollmentId, reason);
      } else if (confirm === "grant_override") {
        next = await grantFinalAssessmentAccess(studentId, enrollmentId, reason);
      } else if (confirm === "revoke_override") {
        next = await revokeFinalAssessmentAccess(studentId, enrollmentId, reason);
      } else if (confirm === "complete_lesson" && lessonId) {
        next = await markLessonComplete(
          studentId,
          enrollmentId,
          lessonId,
          reason,
        );
      } else if (confirm === "revert_lesson" && lessonId) {
        next = await revertAdminLessonCompletion(
          studentId,
          enrollmentId,
          lessonId,
          reason,
        );
      } else {
        throw new Error("إجراء غير صالح.");
      }
      setData(next);
      setConfirm(null);
      setReason("");
      setLessonId(null);
      onChanged();
    } catch (e) {
      setError(progressApiErrorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[80] flex items-end justify-center bg-black/40 p-0 sm:items-center sm:p-4"
      role="presentation"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        dir="rtl"
        className="flex max-h-[min(94vh,44rem)] w-full max-w-xl flex-col overflow-hidden rounded-t-2xl border border-border bg-card shadow-2xl sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-2 border-b border-border/70 px-4 py-3">
          <div className="min-w-0">
            <h2 id={titleId} className="text-sm font-bold text-heading">
              إدارة التقدم
            </h2>
            <p className="mt-0.5 truncate text-[0.6875rem] text-muted-foreground">
              {courseTitle}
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

        <div className="flex-1 space-y-3 overflow-y-auto px-4 py-3">
          {loading ? (
            <div className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
              جارٍ التحميل…
            </div>
          ) : null}

          {error ? (
            <p className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-[0.6875rem] text-red-900">
              {error}
            </p>
          ) : null}

          {data ? (
            <>
              <div className="rounded-xl border border-border/70 bg-muted/20 px-3 py-2.5">
                <div className="flex items-center justify-between gap-2 text-[0.6875rem]">
                  <span className="font-semibold text-heading">تقدّم الدروس</span>
                  <span className="tabular-nums text-muted-foreground">
                    {data.progress.completedLessons}/{data.progress.totalLessons} ·{" "}
                    {data.progress.progressPercent}%
                  </span>
                </div>
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-border/80">
                  <div
                    className="h-full rounded-full bg-primary transition-all"
                    style={{ width: `${data.progress.progressPercent}%` }}
                  />
                </div>
              </div>

              <div className="rounded-xl border border-border/70 px-3 py-2.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[0.6875rem] font-semibold text-heading">
                    الاختبار النهائي
                  </span>
                  <Badge variant="secondary" className="text-[0.5625rem]">
                    {eligibilityLabelAr(data.finalEligibility.code)}
                  </Badge>
                </div>
                <p className="mt-1 text-[0.625rem] leading-relaxed text-muted-foreground">
                  {data.finalEligibility.reason}
                </p>
                {data.finalEligibility.unmetPrerequisites.length > 0 ? (
                  <ul className="mt-1.5 list-disc pe-4 text-[0.625rem] text-amber-900">
                    {data.finalEligibility.unmetPrerequisites.map((r) => (
                      <li key={r}>{r}</li>
                    ))}
                  </ul>
                ) : null}
                {data.submission ? (
                  <p className="mt-1 text-[0.625rem] text-muted-foreground">
                    تسليم: {data.submission.reviewStatus}
                    {data.submission.submittedAt
                      ? ` · ${new Date(data.submission.submittedAt).toLocaleString("ar")}`
                      : ""}
                  </p>
                ) : null}
              </div>

              {!confirm ? (
                <div className="flex flex-wrap gap-1.5">
                  <Button
                    type="button"
                    size="sm"
                    className="h-8 rounded-full px-3 text-[0.6875rem]"
                    disabled={
                      busy || data.progress.remainingLessons === 0
                    }
                    onClick={() => {
                      setConfirm("complete_all");
                      setReason("");
                    }}
                  >
                    <CheckCircle2 className="me-1 h-3.5 w-3.5" />
                    إكمال جميع الدروس
                  </Button>
                  {!data.finalEligibility.overrideActive ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-8 rounded-full px-3 text-[0.6875rem]"
                      disabled={
                        busy ||
                        !data.finalAssessment?.isEnabled ||
                        data.finalEligibility.code === "submitted" ||
                        data.finalEligibility.code === "enrollment_inactive"
                      }
                      onClick={() => {
                        setConfirm("grant_override");
                        setReason("");
                      }}
                    >
                      <Unlock className="me-1 h-3.5 w-3.5" />
                      إتاحة الاختبار النهائي
                    </Button>
                  ) : (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-8 rounded-full border-amber-200 px-3 text-[0.6875rem] text-amber-900"
                      disabled={busy}
                      onClick={() => {
                        setConfirm("revoke_override");
                        setReason("");
                      }}
                    >
                      <Lock className="me-1 h-3.5 w-3.5" />
                      إلغاء الإتاحة الاستثنائية
                    </Button>
                  )}
                </div>
              ) : (
                <div className="space-y-2 rounded-xl border border-amber-200 bg-amber-50/70 px-3 py-2.5">
                  <p className="text-[0.6875rem] font-semibold text-amber-950">
                    تأكيد العملية
                  </p>
                  <p className="text-[0.625rem] text-amber-900/90">
                    {confirm === "complete_all"
                      ? `سيتم تعليم ${data.progress.remainingLessons} درساً متبقياً كمكتمل إدارياً دون اختراع وقت مشاهدة، ودون إصدار شهادة أو اجتياز اختبارات.`
                      : confirm === "grant_override"
                        ? "سيُفتح الاختبار النهائي لهذا الطالب دون رفع نسبة تقدّم الدروس إلى 100٪."
                        : confirm === "revoke_override"
                          ? "سيُلغى الاستثناء فقط دون حذف أي تسليمات أو نتائج."
                          : confirm === "revert_lesson"
                            ? "تراجع عن إكمال إداري فقط — لن يُمس إكمال الطالب الحقيقي."
                            : "تعليمليم هذا الدرس كمكتمل إدارياً."}
                  </p>
                  <div className="space-y-1">
                    <Label htmlFor="progress-reason" className="text-xs">
                      السبب
                    </Label>
                    <Textarea
                      id="progress-reason"
                      value={reason}
                      disabled={busy}
                      className="min-h-[72px] rounded-xl text-sm"
                      placeholder="اكتب سبباً واضحاً لهذه العملية…"
                      onChange={(e) => setReason(e.target.value)}
                    />
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <Button
                      type="button"
                      size="sm"
                      className="h-8 rounded-full px-3 text-[0.6875rem]"
                      disabled={busy}
                      onClick={() => void runAction()}
                    >
                      {busy ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        "تأكيد"
                      )}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="h-8 rounded-full px-3 text-[0.6875rem]"
                      disabled={busy}
                      onClick={() => {
                        setConfirm(null);
                        setLessonId(null);
                        setReason("");
                      }}
                    >
                      إلغاء
                    </Button>
                  </div>
                </div>
              )}

              <div className="rounded-xl border border-border/70">
                <button
                  type="button"
                  className="flex w-full items-center justify-between px-3 py-2 text-start text-[0.6875rem] font-semibold text-heading"
                  onClick={() => setLessonsOpen((v) => !v)}
                >
                  <span>الدروس الفردية</span>
                  {lessonsOpen ? (
                    <ChevronUp className="h-4 w-4" />
                  ) : (
                    <ChevronDown className="h-4 w-4" />
                  )}
                </button>
                {lessonsOpen ? (
                  <div className="space-y-2 border-t border-border/60 px-3 py-2">
                    <Input
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="بحث في الدروس…"
                      className="h-8 rounded-lg text-xs"
                    />
                    <ul className="max-h-52 space-y-1 overflow-y-auto">
                      {filteredLessons.map((lesson) => (
                        <li
                          key={lesson.id}
                          className="flex items-center justify-between gap-2 rounded-lg border border-border/50 px-2 py-1.5"
                        >
                          <div className="min-w-0">
                            <p className="truncate text-[0.6875rem] font-medium text-heading">
                              {lesson.title}
                            </p>
                            <p className="text-[0.5625rem] text-muted-foreground">
                              {lesson.isCompleted
                                ? lesson.adminCompleted
                                  ? "مكتمل (إداري)"
                                  : "مكتمل"
                                : "غير مكتمل"}
                              {lesson.sectionTitle
                                ? ` · ${lesson.sectionTitle}`
                                : ""}
                            </p>
                          </div>
                          <div className="flex shrink-0 gap-1">
                            {!lesson.isCompleted ? (
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                className="h-7 rounded-md px-2 text-[0.5625rem]"
                                disabled={busy}
                                onClick={() => {
                                  setLessonId(lesson.id);
                                  setConfirm("complete_lesson");
                                  setReason("");
                                }}
                              >
                                إكمال
                              </Button>
                            ) : null}
                            {lesson.isCompleted && lesson.adminCompleted ? (
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                className="h-7 rounded-md px-2 text-[0.5625rem] text-amber-900"
                                disabled={busy}
                                onClick={() => {
                                  setLessonId(lesson.id);
                                  setConfirm("revert_lesson");
                                  setReason("");
                                }}
                              >
                                <RotateCcw className="me-0.5 h-3 w-3" />
                                تراجع
                              </Button>
                            ) : null}
                          </div>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </div>

              <p className="text-[0.5625rem] leading-relaxed text-muted-foreground">
                العمليات تُسجَّل في سجل التدقيق. لا تُصدر شهادات ولا تُجتاز اختبارات
                تلقائياً. لا تُختلق سجلات مشاهدة فيديو.
              </p>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}
