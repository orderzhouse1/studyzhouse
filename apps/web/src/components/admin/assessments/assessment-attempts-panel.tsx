"use client";

import { ClipboardList, Loader2, X } from "lucide-react";
import { useCallback, useEffect, useId, useState } from "react";

import { AssessmentAttemptDetailDrawer } from "@/components/admin/assessments/assessment-attempt-detail-drawer";
import {
  AssessmentAttemptsFilters,
  EMPTY_ATTEMPTS_FILTERS,
  type AttemptsFilterState,
} from "@/components/admin/assessments/assessment-attempts-filters";
import { AssessmentAttemptsTable } from "@/components/admin/assessments/assessment-attempts-table";
import { AssessmentOverrideModal } from "@/components/admin/assessments/assessment-override-modal";
import { AssessmentSchemaNotReadyBanner } from "@/components/admin/assessments/assessment-schema-not-ready-banner";
import { Button } from "@/components/ui/button";
import {
  ASSESSMENT_SCHEMA_NOT_READY_ATTEMPTS_MESSAGE,
  adminMessageForAssessmentError,
  isAssessmentSchemaNotReadyError,
  listAssessmentAttempts,
  type AdminAssessmentAttemptSummary,
} from "@/lib/admin-assessment-api";

const PAGE_SIZE = 20;

export function AssessmentAttemptsPanel({
  assessmentId,
  scope,
  compact,
}: {
  assessmentId: string;
  scope: "COURSE_FINAL" | "LESSON_QUIZ";
  /** When true, render as a compact block (e.g. inside lesson drawer). */
  compact?: boolean;
}): React.ReactElement {
  const titleId = useId();
  const [open, setOpen] = useState(false);
  const [filters, setFilters] = useState<AttemptsFilterState>(
    EMPTY_ATTEMPTS_FILTERS,
  );
  const [applied, setApplied] = useState<AttemptsFilterState>(
    EMPTY_ATTEMPTS_FILTERS,
  );
  const [page, setPage] = useState(1);
  const [items, setItems] = useState<AdminAssessmentAttemptSummary[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [schemaNotReady, setSchemaNotReady] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [overrideAttempt, setOverrideAttempt] =
    useState<AdminAssessmentAttemptSummary | null>(null);

  const sectionTitle =
    scope === "COURSE_FINAL"
      ? "محاولات الاختبار النهائي"
      : "محاولات اختبار الدرس";

  const load = useCallback(async (): Promise<void> => {
    setLoading(true);
    setError(null);
    setSchemaNotReady(false);
    try {
      const data = await listAssessmentAttempts(assessmentId, {
        studentId: applied.studentId || undefined,
        status: applied.status || undefined,
        passed: applied.passed || undefined,
        dateFrom: applied.dateFrom
          ? new Date(applied.dateFrom).toISOString()
          : undefined,
        dateTo: applied.dateTo
          ? new Date(`${applied.dateTo}T23:59:59.999`).toISOString()
          : undefined,
        page,
        limit: PAGE_SIZE,
      });
      setItems(data.items);
      setTotal(data.total);
    } catch (e) {
      setItems([]);
      setTotal(0);
      if (isAssessmentSchemaNotReadyError(e)) {
        setSchemaNotReady(true);
        return;
      }
      setError(adminMessageForAssessmentError(e));
    } finally {
      setLoading(false);
    }
  }, [assessmentId, applied, page]);

  useEffect(() => {
    if (!open) return;
    void load();
  }, [open, load]);

  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent): void {
      if (e.key === "Escape" && !detailId && !overrideAttempt) {
        setOpen(false);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, detailId, overrideAttempt]);

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  function applyFilters(): void {
    setPage(1);
    setApplied(filters);
  }

  function resetFilters(): void {
    setFilters(EMPTY_ATTEMPTS_FILTERS);
    setApplied(EMPTY_ATTEMPTS_FILTERS);
    setPage(1);
  }

  return (
    <section
      className={
        compact
          ? "space-y-2 border-t border-border/70 pt-4"
          : "space-y-3 rounded-xl border border-border/70 bg-muted/15 p-3"
      }
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-bold text-heading">{sectionTitle}</h3>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="rounded-xl"
          onClick={() => setOpen(true)}
        >
          <ClipboardList className="h-3.5 w-3.5" aria-hidden />
          عرض المحاولات
        </Button>
      </div>

      {open ? (
        <div
          className="fixed inset-0 z-[70] flex justify-end bg-heading/40 backdrop-blur-[1px]"
          role="presentation"
          onClick={() => setOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            dir="rtl"
            className="flex h-full w-full max-w-4xl flex-col overflow-hidden border-s border-border bg-card shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-2 border-b border-border/80 px-4 py-3">
              <div>
                <h2 id={titleId} className="text-sm font-bold text-heading">
                  {sectionTitle}
                </h2>
                <p className="mt-0.5 text-[0.6875rem] text-muted-foreground">
                  إجمالي المحاولات: {total}
                </p>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-8 w-8 p-0"
                onClick={() => setOpen(false)}
                aria-label="إغلاق"
              >
                <X className="h-4 w-4" />
              </Button>
            </div>

            <div className="flex-1 space-y-3 overflow-y-auto px-4 py-4">
              {schemaNotReady ? (
                <AssessmentSchemaNotReadyBanner
                  message={ASSESSMENT_SCHEMA_NOT_READY_ATTEMPTS_MESSAGE}
                />
              ) : (
                <>
                  <AssessmentAttemptsFilters
                    value={filters}
                    onChange={setFilters}
                    onApply={applyFilters}
                    onReset={resetFilters}
                    disabled={loading}
                  />

                  {notice ? (
                    <p className="rounded-lg border border-emerald-200 bg-emerald-50/80 px-2.5 py-1.5 text-xs text-emerald-900">
                      {notice}
                    </p>
                  ) : null}
                  {error ? (
                    <p className="text-xs text-destructive">{error}</p>
                  ) : null}

                  {loading ? (
                    <p className="flex items-center gap-2 text-sm text-muted-foreground">
                      <Loader2 className="h-4 w-4 animate-spin" />
                      جارٍ تحميل المحاولات…
                    </p>
                  ) : (
                    <AssessmentAttemptsTable
                      items={items}
                      busy={loading}
                      onViewDetail={(id) => setDetailId(id)}
                      onOverride={(row) => setOverrideAttempt(row)}
                    />
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <p className="text-[0.6875rem] text-muted-foreground">
                      صفحة {page} من {totalPages}
                    </p>
                    <div className="flex gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-8 rounded-lg text-xs"
                        disabled={loading || page <= 1}
                        onClick={() => setPage((p) => Math.max(1, p - 1))}
                      >
                        السابق
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-8 rounded-lg text-xs"
                        disabled={loading || page >= totalPages}
                        onClick={() =>
                          setPage((p) => Math.min(totalPages, p + 1))
                        }
                      >
                        التالي
                      </Button>
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      ) : null}

      <AssessmentAttemptDetailDrawer
        open={Boolean(detailId)}
        attemptId={detailId}
        onClose={() => setDetailId(null)}
        onOpenOverride={() => {
          const row = items.find((i) => i.id === detailId) ?? null;
          if (row) setOverrideAttempt(row);
        }}
        onSchemaNotReady={() => setSchemaNotReady(true)}
      />

      <AssessmentOverrideModal
        open={Boolean(overrideAttempt)}
        attemptId={overrideAttempt?.id ?? null}
        studentLabel={
          overrideAttempt?.student
            ? `${overrideAttempt.student.fullName} · ${overrideAttempt.student.email}`
            : null
        }
        onClose={() => setOverrideAttempt(null)}
        onSuccess={() => {
          setNotice("تم تنفيذ الإجراء الإداري بنجاح.");
          setOverrideAttempt(null);
          void load();
          if (detailId) {
            // keep detail open; drawer will refresh on next open — force remount by toggling
            const id = detailId;
            setDetailId(null);
            window.setTimeout(() => setDetailId(id), 0);
          }
        }}
      />
    </section>
  );
}
