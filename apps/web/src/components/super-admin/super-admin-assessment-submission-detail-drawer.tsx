"use client";

import { Loader2, X } from "lucide-react";
import { useCallback, useEffect, useId, useState } from "react";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  getSuperAdminStudentSubmissions,
  messageForSuperAdminSubmissionError,
  reviewSuperAdminAssessmentSubmission,
  superAdminSubmissionFileUrl,
  type SuperAdminGroupedSubmission,
  type SuperAdminStudentSubmissionsGrouped,
} from "@/lib/super-admin-assessment-submission-api";

const STATUS_AR: Record<string, string> = {
  SUBMITTED: "مُسلَّم",
  UNDER_REVIEW: "قيد المراجعة",
  REVIEWED: "مراجع",
  PASSED: "ناجح",
  FAILED: "راسب",
  submitted: "مُسلَّم",
  under_review: "قيد المراجعة",
  reviewed: "مراجع",
  passed: "ناجح",
  failed: "راسب",
};

function SubmissionBlock({
  item,
  onReviewed,
}: {
  item: SuperAdminGroupedSubmission;
  onReviewed: () => void;
}): React.ReactElement {
  const [notes, setNotes] = useState(item.reviewerNotes ?? "");
  const [status, setStatus] = useState(item.reviewStatus);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  async function saveReview(): Promise<void> {
    setSaving(true);
    setError(null);
    setOk(null);
    try {
      const result = await reviewSuperAdminAssessmentSubmission(
        item.submissionId,
        {
          reviewStatus: status,
          reviewerNotes: notes.trim() || null,
        },
      );
      setOk(result.message);
      onReviewed();
    } catch (e) {
      setError(messageForSuperAdminSubmissionError(e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <article className="space-y-3 rounded-xl border border-border/70 bg-muted/20 p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h4 className="text-sm font-bold text-heading">
            {item.assessmentTitle}
          </h4>
          {item.lessonTitle ? (
            <p className="text-xs text-muted-foreground">{item.lessonTitle}</p>
          ) : null}
          <p className="mt-1 text-[0.6875rem] text-muted-foreground">
            تاريخ التسليم: {new Date(item.submittedAt).toLocaleString("ar")}
            {" · "}
            الحالة: {STATUS_AR[item.reviewStatus] ?? item.reviewStatus}
            {item.score != null ? ` · الدرجة: ${item.score}%` : ""}
          </p>
        </div>
      </div>

      {item.submissionText ? (
        <div>
          <p className="text-xs font-semibold text-heading">نص الحل</p>
          <p className="mt-1 whitespace-pre-wrap rounded-lg border border-border/60 bg-background/80 p-2 text-xs">
            {item.submissionText}
          </p>
        </div>
      ) : null}
      {item.submissionFile ? (
        <a
          className="inline-flex text-xs text-primary underline"
          href={superAdminSubmissionFileUrl(item.submissionFile.downloadPath)}
          target="_blank"
          rel="noreferrer"
        >
          تحميل ملف الحل
          {item.submissionFile.fileName
            ? ` (${item.submissionFile.fileName})`
            : ""}
        </a>
      ) : null}

      {item.aiEvaluationText ? (
        <div>
          <p className="text-xs font-semibold text-heading">
            نص تقييم الذكاء الاصطناعي
          </p>
          <p className="mt-1 whitespace-pre-wrap rounded-lg border border-border/60 bg-background/80 p-2 text-xs">
            {item.aiEvaluationText}
          </p>
        </div>
      ) : null}
      {item.aiEvaluationFile ? (
        <a
          className="inline-flex text-xs text-primary underline"
          href={superAdminSubmissionFileUrl(item.aiEvaluationFile.downloadPath)}
          target="_blank"
          rel="noreferrer"
        >
          تحميل ملف التقييم
          {item.aiEvaluationFile.fileName
            ? ` (${item.aiEvaluationFile.fileName})`
            : ""}
        </a>
      ) : null}

      <div className="space-y-2 border-t border-border/50 pt-3">
        <p className="text-xs font-semibold text-heading">مراجعة المشرف</p>
        <select
          className="h-9 w-full rounded-xl border border-input bg-background px-3 text-xs"
          value={status}
          onChange={(e) => setStatus(e.target.value)}
        >
          <option value="SUBMITTED">مُسلَّم</option>
          <option value="UNDER_REVIEW">قيد المراجعة</option>
          <option value="REVIEWED">مراجع</option>
          <option value="PASSED">ناجح</option>
          <option value="FAILED">راسب</option>
        </select>
        <Textarea
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          rows={3}
          className="rounded-xl text-xs"
          placeholder="ملاحظات المراجع (اختياري)"
        />
        {error ? <p className="text-xs text-destructive">{error}</p> : null}
        {ok ? <p className="text-xs text-emerald-700">{ok}</p> : null}
        <Button
          type="button"
          size="sm"
          className="rounded-xl"
          disabled={saving}
          onClick={() => void saveReview()}
        >
          {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
          حفظ المراجعة
        </Button>
      </div>
    </article>
  );
}

export function SuperAdminAssessmentSubmissionDetailDrawer({
  open,
  userId,
  onClose,
  onChanged,
}: {
  open: boolean;
  userId: string | null;
  onClose: () => void;
  onChanged?: () => void;
}): React.ReactElement | null {
  const titleId = useId();
  const [data, setData] = useState<SuperAdminStudentSubmissionsGrouped | null>(
    null,
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (): Promise<void> => {
    if (!userId) return;
    setLoading(true);
    setError(null);
    try {
      const result = await getSuperAdminStudentSubmissions(userId);
      setData(result);
    } catch (e) {
      setData(null);
      setError(messageForSuperAdminSubmissionError(e));
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    if (!open || !userId) return;
    void load();
  }, [open, userId, load]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/40">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="flex h-full w-full max-w-xl flex-col overflow-hidden border-s border-border/70 bg-card shadow-xl"
        dir="rtl"
      >
        <div className="flex items-start justify-between gap-3 border-b border-border/70 p-4">
          <div>
            <h2 id={titleId} className="text-base font-bold text-heading">
              تسليمات الطالب
            </h2>
            {data ? (
              <p className="mt-1 text-xs text-muted-foreground">
                {data.student.fullName} ·{" "}
                <span dir="ltr">{data.student.email}</span>
              </p>
            ) : null}
          </div>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="rounded-xl"
            onClick={onClose}
            aria-label="إغلاق"
          >
            <X className="h-4 w-4" />
          </Button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto p-4">
          {loading ? (
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
              جارٍ التحميل…
            </p>
          ) : null}
          {error ? <p className="text-sm text-destructive">{error}</p> : null}

          {data?.courses.map((course) => (
            <section key={course.courseId} className="space-y-3">
              <h3 className="text-sm font-bold text-heading">
                {course.courseTitle}
              </h3>

              <div className="space-y-2">
                <p className="text-xs font-semibold text-muted-foreground">
                  الاختبار النهائي للكورس
                </p>
                {course.courseFinal ? (
                  <SubmissionBlock
                    item={course.courseFinal}
                    onReviewed={() => {
                      void load();
                      onChanged?.();
                    }}
                  />
                ) : (
                  <p className="text-xs text-muted-foreground">
                    لا يوجد تسليم للاختبار النهائي.
                  </p>
                )}
              </div>

              <div className="space-y-2">
                <p className="text-xs font-semibold text-muted-foreground">
                  اختبارات الدروس
                </p>
                {course.lessonQuizzes.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    لا توجد تسليمات لاختبارات الدروس.
                  </p>
                ) : (
                  course.lessonQuizzes.map((quiz) => (
                    <SubmissionBlock
                      key={quiz.submissionId}
                      item={quiz}
                      onReviewed={() => {
                        void load();
                        onChanged?.();
                      }}
                    />
                  ))
                )}
              </div>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}
