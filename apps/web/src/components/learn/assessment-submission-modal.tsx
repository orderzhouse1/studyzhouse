"use client";

import { Loader2, Upload, X } from "lucide-react";
import { useEffect, useId, useState } from "react";

import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  fileToAssessmentSubmissionDataUrl,
  getStudentAssessmentSubmission,
  studentMessageForAssessmentError,
  studentSubmissionFileDownloadUrl,
  upsertStudentAssessmentSubmission,
  type StudentAssessmentSubmission,
} from "@/lib/student-assessment-api";
import { invalidateStudentDataCache } from "@/lib/student-client-api";

const ACCEPT =
  ".pdf,.doc,.docx,.txt,.png,.jpg,.jpeg,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain,image/png,image/jpeg";

const STATUS_AR: Record<string, string> = {
  not_submitted: "لم يُسلَّم",
  submitted: "تم التسليم",
  under_review: "قيد المراجعة",
  reviewed: "تمت المراجعة",
  passed: "ناجح",
  failed: "راسب",
};

export function AssessmentSubmissionModal({
  open,
  assessmentId,
  assessmentTitle,
  onClose,
  onSaved,
}: {
  open: boolean;
  assessmentId: string;
  assessmentTitle: string;
  onClose: () => void;
  onSaved?: (submission: StudentAssessmentSubmission) => void;
}): React.ReactElement | null {
  const titleId = useId();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [existing, setExisting] = useState<StudentAssessmentSubmission | null>(
    null,
  );

  const [submissionText, setSubmissionText] = useState("");
  const [aiText, setAiText] = useState("");
  const [submissionFile, setSubmissionFile] = useState<File | null>(null);
  const [aiFile, setAiFile] = useState<File | null>(null);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    async function load(): Promise<void> {
      setLoading(true);
      setError(null);
      setSuccess(null);
      try {
        const data = await getStudentAssessmentSubmission(assessmentId);
        if (cancelled) return;
        setExisting(data.submission);
        setSubmissionText(data.submission?.submissionText ?? "");
        setAiText(data.submission?.aiEvaluationText ?? "");
        setSubmissionFile(null);
        setAiFile(null);
      } catch (e) {
        if (!cancelled) setError(studentMessageForAssessmentError(e));
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [open, assessmentId]);

  if (!open) return null;

  async function onSubmit(): Promise<void> {
    setSaving(true);
    setError(null);
    setSuccess(null);
    try {
      const hasAnswerText = submissionText.trim().length > 0;
      const hasAiText = aiText.trim().length > 0;
      const hasAnswerFile = Boolean(submissionFile) || Boolean(existing?.submissionFile);
      const hasAiFile = Boolean(aiFile) || Boolean(existing?.aiEvaluationFile);

      if (!hasAnswerText && !submissionFile && !existing?.submissionFile) {
        setError("أضف حل الاختبار كنص أو ملف.");
        return;
      }
      if (!hasAiText && !aiFile && !existing?.aiEvaluationFile) {
        setError("أضف نتيجة تقييم الذكاء الاصطناعي كنص أو ملف.");
        return;
      }
      // satisfy no-unused when only existing files
      void hasAnswerFile;
      void hasAiFile;

      const body: Parameters<typeof upsertStudentAssessmentSubmission>[1] = {};
      if (submissionText.trim()) body.submissionText = submissionText.trim();
      if (aiText.trim()) body.aiEvaluationText = aiText.trim();
      if (submissionFile) {
        const f = await fileToAssessmentSubmissionDataUrl(submissionFile);
        body.submissionFileBase64 = f.dataUrl;
        body.submissionFileName = f.fileName;
      }
      if (aiFile) {
        const f = await fileToAssessmentSubmissionDataUrl(aiFile);
        body.aiEvaluationFileBase64 = f.dataUrl;
        body.aiEvaluationFileName = f.fileName;
      }

      const result = await upsertStudentAssessmentSubmission(
        assessmentId,
        body,
      );
      invalidateStudentDataCache();
      setExisting(result.submission);
      setSuccess(result.message);
      setSubmissionFile(null);
      setAiFile(null);
      onSaved?.(result.submission);
    } catch (e) {
      setError(studentMessageForAssessmentError(e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-3 sm:items-center">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-border/70 bg-card p-4 shadow-xl sm:p-5"
      >
        <div className="mb-4 flex items-start justify-between gap-3">
          <div>
            <h2 id={titleId} className="text-base font-bold text-heading">
              تسليم الاختبار
            </h2>
            <p className="mt-1 text-xs text-muted-foreground">
              {assessmentTitle}
            </p>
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

        {loading ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            جارٍ التحميل…
          </p>
        ) : (
          <div className="space-y-4">
            {existing ? (
              <p className="rounded-xl border border-primary/20 bg-primary/5 px-3 py-2 text-xs text-heading">
                الحالة: {STATUS_AR[existing.uiStatus] ?? existing.uiStatus}
                {existing.submittedAt
                  ? ` · آخر تسليم: ${new Date(existing.submittedAt).toLocaleString("ar")}`
                  : null}
              </p>
            ) : null}

            <section className="space-y-2">
              <h3 className="text-sm font-semibold text-heading">حل الاختبار</h3>
              <div className="space-y-1.5">
                <Label htmlFor="submission-text">نص الحل (اختياري مع الملف)</Label>
                <Textarea
                  id="submission-text"
                  value={submissionText}
                  onChange={(e) => setSubmissionText(e.target.value)}
                  rows={4}
                  className="rounded-xl"
                  placeholder="اكتب حل الاختبار هنا…"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="submission-file">ملف الحل</Label>
                <input
                  id="submission-file"
                  type="file"
                  accept={ACCEPT}
                  className="block w-full text-xs"
                  onChange={(e) =>
                    setSubmissionFile(e.target.files?.[0] ?? null)
                  }
                />
                {existing?.submissionFile ? (
                  <a
                    className="inline-flex text-xs text-primary underline"
                    href={studentSubmissionFileDownloadUrl(
                      existing.submissionFile.downloadPath,
                    )}
                    target="_blank"
                    rel="noreferrer"
                  >
                    تحميل الملف الحالي
                    {existing.submissionFile.fileName
                      ? `: ${existing.submissionFile.fileName}`
                      : ""}
                  </a>
                ) : null}
              </div>
            </section>

            <section className="space-y-2">
              <h3 className="text-sm font-semibold text-heading">
                نتيجة تقييم الذكاء الاصطناعي
              </h3>
              <div className="space-y-1.5">
                <Label htmlFor="ai-text">نص التقييم</Label>
                <Textarea
                  id="ai-text"
                  value={aiText}
                  onChange={(e) => setAiText(e.target.value)}
                  rows={4}
                  className="rounded-xl"
                  placeholder="الصق نتيجة التقييم من ChatGPT هنا…"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="ai-file">ملف التقييم</Label>
                <input
                  id="ai-file"
                  type="file"
                  accept={ACCEPT}
                  className="block w-full text-xs"
                  onChange={(e) => setAiFile(e.target.files?.[0] ?? null)}
                />
                {existing?.aiEvaluationFile ? (
                  <a
                    className="inline-flex text-xs text-primary underline"
                    href={studentSubmissionFileDownloadUrl(
                      existing.aiEvaluationFile.downloadPath,
                    )}
                    target="_blank"
                    rel="noreferrer"
                  >
                    تحميل ملف التقييم الحالي
                    {existing.aiEvaluationFile.fileName
                      ? `: ${existing.aiEvaluationFile.fileName}`
                      : ""}
                  </a>
                ) : null}
              </div>
            </section>

            <p className="text-[0.6875rem] text-muted-foreground">
              الأنواع المدعومة: PDF، DOC، DOCX، TXT، PNG، JPG — الحد الأقصى 20
              ميجابايت لكل ملف. يجب توفير حل + تقييم (نص أو ملف لكل منهما).
            </p>

            {error ? (
              <p className="text-xs text-destructive">{error}</p>
            ) : null}
            {success ? (
              <p className="text-xs text-emerald-700">{success}</p>
            ) : null}

            <div className="flex flex-wrap justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                className="rounded-xl"
                onClick={onClose}
                disabled={saving}
              >
                إغلاق
              </Button>
              <Button
                type="button"
                className="rounded-xl"
                disabled={saving}
                onClick={() => void onSubmit()}
              >
                {saving ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Upload className="h-4 w-4" />
                )}
                {existing ? "تحديث التسليم" : "تسليم الاختبار"}
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
