"use client";

import { Loader2, Sparkles, Upload, X } from "lucide-react";
import { useEffect, useId, useState } from "react";

import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  evaluateStudentAnswerWithGemini,
  fileToAssessmentSubmissionDataUrl,
  getStudentGeminiCapability,
  studentMessageForAssessmentError,
  submitWithGeminiEvaluation,
  type GeminiCapability,
  type StudentAiEvaluation,
} from "@/lib/student-assessment-api";
import { invalidateStudentDataCache } from "@/lib/student-client-api";

function newIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `idem-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export function AssessmentGeminiAuditorModal({
  open,
  assessmentId,
  assessmentTitle,
  onClose,
  onSubmitted,
}: {
  open: boolean;
  assessmentId: string;
  assessmentTitle: string;
  onClose: () => void;
  onSubmitted?: (status: string) => void;
}): React.ReactElement | null {
  const titleId = useId();
  const [capability, setCapability] = useState<GeminiCapability | null>(null);
  const [loadingCap, setLoadingCap] = useState(true);
  const [answerText, setAnswerText] = useState("");
  const [answerFile, setAnswerFile] = useState<File | null>(null);
  const [evaluating, setEvaluating] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [evaluation, setEvaluation] = useState<StudentAiEvaluation | null>(null);
  const [followUp, setFollowUp] = useState("");
  const [idempotencyKey, setIdempotencyKey] = useState(newIdempotencyKey);
  const [evaluateElapsedSec, setEvaluateElapsedSec] = useState(0);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoadingCap(true);
    setError(null);
    setEvaluation(null);
    setIdempotencyKey(newIdempotencyKey());
    void getStudentGeminiCapability(assessmentId)
      .then((data) => {
        if (!cancelled) setCapability(data);
      })
      .catch((e) => {
        if (!cancelled) setError(studentMessageForAssessmentError(e));
      })
      .finally(() => {
        if (!cancelled) setLoadingCap(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, assessmentId]);

  useEffect(() => {
    if (!evaluating) {
      setEvaluateElapsedSec(0);
      return;
    }
    const started = Date.now();
    const id = window.setInterval(() => {
      setEvaluateElapsedSec(Math.floor((Date.now() - started) / 1000));
    }, 1000);
    return () => window.clearInterval(id);
  }, [evaluating]);

  if (!open) return null;

  async function runEvaluate(withFollowUp?: string): Promise<void> {
    setEvaluating(true);
    setError(null);
    try {
      let answerFileBase64: string | undefined;
      let answerFileName: string | undefined;
      if (answerFile) {
        const f = await fileToAssessmentSubmissionDataUrl(answerFile);
        answerFileBase64 = f.dataUrl;
        answerFileName = f.fileName;
      }
      if (!answerText.trim() && !answerFileBase64) {
        setError("أضف إجابتك كنص أو ملف قبل التقييم.");
        return;
      }
      const key = withFollowUp ? newIdempotencyKey() : idempotencyKey;
      if (withFollowUp) setIdempotencyKey(key);
      const result = await evaluateStudentAnswerWithGemini(assessmentId, {
        answerText: answerText.trim() || undefined,
        answerFileBase64,
        answerFileName,
        idempotencyKey: key,
        followUpQuestion: withFollowUp?.trim() || undefined,
      });
      setEvaluation(result.evaluation);
      if (typeof result.remainingEvaluations === "number" && capability) {
        setCapability({
          ...capability,
          remainingEvaluations: result.remainingEvaluations,
        });
      }
    } catch (e) {
      setError(studentMessageForAssessmentError(e));
    } finally {
      setEvaluating(false);
    }
  }

  async function runSubmit(): Promise<void> {
    if (!evaluation || evaluation.status !== "COMPLETED") {
      setError("أكمل التقييم الذكي قبل التسليم.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      let answerFileBase64: string | undefined;
      let answerFileName: string | undefined;
      if (answerFile) {
        const f = await fileToAssessmentSubmissionDataUrl(answerFile);
        answerFileBase64 = f.dataUrl;
        answerFileName = f.fileName;
      }
      const result = await submitWithGeminiEvaluation(assessmentId, {
        evaluationId: evaluation.id,
        answerText: answerText.trim() || undefined,
        answerFileBase64,
        answerFileName,
      });
      invalidateStudentDataCache();
      onSubmitted?.(result.submission.uiStatus);
      onClose();
    } catch (e) {
      setError(studentMessageForAssessmentError(e));
    } finally {
      setSubmitting(false);
    }
  }

  const structured = evaluation?.structuredResult;
  const busy = evaluating || submitting;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-3 sm:items-center">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="max-h-[94vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-border/70 bg-card p-4 shadow-xl sm:p-5"
        dir="rtl"
      >
        <div className="mb-3 flex items-start justify-between gap-3">
          <div>
            <p className="text-[0.6875rem] font-medium text-primary">المدقق الذكي</p>
            <h2 id={titleId} className="text-base font-bold text-heading">
              {assessmentTitle}
            </h2>
          </div>
          <button
            type="button"
            className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted"
            onClick={onClose}
            aria-label="إغلاق"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {loadingCap ? (
          <div className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            جاري التحميل…
          </div>
        ) : (
          <div className="space-y-4">
            {capability?.disclosure ? (
              <p className="rounded-xl border border-amber-200/80 bg-amber-50/80 px-3 py-2 text-[0.6875rem] leading-relaxed text-amber-900">
                {capability.disclosure}
              </p>
            ) : null}

            <div className="space-y-2">
              <Label htmlFor="gemini-answer">إجابتك</Label>
              <Textarea
                id="gemini-answer"
                value={answerText}
                onChange={(e) => {
                  setAnswerText(e.target.value);
                  setEvaluation(null);
                  setIdempotencyKey(newIdempotencyKey());
                }}
                rows={6}
                placeholder="اكتب إجابتك هنا، أو أرفق ملفًا…"
                disabled={busy}
              />
              <label className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
                <Upload className="h-3.5 w-3.5" />
                <span>{answerFile ? answerFile.name : "إرفاق ملف الإجابة (PDF/صورة/نص)"}</span>
                <input
                  type="file"
                  accept=".pdf,.txt,.png,.jpg,.jpeg,.webp,application/pdf,text/plain,image/*"
                  className="sr-only"
                  disabled={busy}
                  onChange={(e) => {
                    setAnswerFile(e.target.files?.[0] ?? null);
                    setEvaluation(null);
                    setIdempotencyKey(newIdempotencyKey());
                  }}
                />
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                disabled={busy || (capability != null && !capability.enabled)}
                onClick={() => void runEvaluate()}
              >
                {evaluating ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" />
                )}
                تقييم إجابتي
              </Button>
              {capability ? (
                <span className="text-[0.6875rem] text-muted-foreground">
                  المتبقي: {capability.remainingEvaluations} / {capability.maxEvaluations}
                </span>
              ) : null}
            </div>

            {capability && !capability.enabled ? (
              <p className="text-[0.6875rem] text-amber-700">
                المدقق الذكي غير متاح حالياً لهذا الاختبار.
              </p>
            ) : null}

            {evaluating ? (
              <div className="rounded-xl border border-primary/20 bg-primary/[0.04] px-3 py-4 text-center text-xs text-heading">
                <Loader2 className="mx-auto mb-2 h-5 w-5 animate-spin text-primary" />
                جاري تحليل إجابتك وفق تعليمات المعلّم…
                <p className="mt-2 text-[0.6875rem] text-muted-foreground">
                  قد يستغرق التقييم دقيقة أو أكثر حسب حجم الملفات. مرّ{" "}
                  {evaluateElapsedSec} ث.
                  {evaluateElapsedSec >= 75
                    ? " إذا انتهت المهلة ستظهر رسالة إعادة محاولة دون فقدان إجابتك."
                    : ""}
                </p>
              </div>
            ) : null}

            {structured && evaluation?.status === "COMPLETED" ? (
              <div className="space-y-3 rounded-xl border border-border/70 bg-background/80 p-3">
                <div className="flex items-baseline justify-between gap-2">
                  <p className="text-sm font-bold text-heading">نتيجة التقييم</p>
                  <p className="text-lg font-bold text-primary">
                    {evaluation.score ?? structured.score}
                    <span className="text-sm font-medium text-muted-foreground">
                      {" "}
                      / {evaluation.maxScore ?? structured.maxScore}
                    </span>
                  </p>
                </div>
                <p className="text-xs leading-relaxed text-heading/90">
                  {structured.summary}
                </p>
                {structured.strengths.length > 0 ? (
                  <div>
                    <p className="mb-1 text-[0.6875rem] font-semibold text-heading">
                      نقاط القوة
                    </p>
                    <ul className="list-disc space-y-0.5 pe-4 text-[0.6875rem] text-heading/85">
                      {structured.strengths.map((s) => (
                        <li key={s}>{s}</li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                {structured.improvements.length > 0 ? (
                  <div>
                    <p className="mb-1 text-[0.6875rem] font-semibold text-heading">
                      جوانب تحتاج تحسينًا
                    </p>
                    <ul className="list-disc space-y-0.5 pe-4 text-[0.6875rem] text-heading/85">
                      {structured.improvements.map((s) => (
                        <li key={s}>{s}</li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                {structured.rubricBreakdown.length > 0 ? (
                  <div>
                    <p className="mb-1 text-[0.6875rem] font-semibold text-heading">
                      تفصيل المعايير
                    </p>
                    <ul className="space-y-1 text-[0.6875rem] text-heading/85">
                      {structured.rubricBreakdown.map((r) => (
                        <li
                          key={r.criterion}
                          className="rounded-lg border border-border/50 px-2 py-1.5"
                        >
                          <span className="font-medium">{r.criterion}</span>
                          {r.score != null ? (
                            <span className="text-muted-foreground">
                              {" "}
                              — {r.score}
                              {r.maxScore != null ? `/${r.maxScore}` : ""}
                            </span>
                          ) : null}
                          {r.comment ? (
                            <p className="mt-0.5 text-muted-foreground">{r.comment}</p>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                <p className="text-[0.625rem] text-muted-foreground">
                  درجة استرشادية فقط · الثقة: {structured.confidence} ·{" "}
                  {structured.readiness}
                </p>

                <div className="space-y-2 border-t border-border/50 pt-3">
                  <Label htmlFor="gemini-followup">سؤال متابعة محدود (اختياري)</Label>
                  <Textarea
                    id="gemini-followup"
                    value={followUp}
                    onChange={(e) => setFollowUp(e.target.value)}
                    rows={2}
                    placeholder="مثال: وضّح معيار المراجع فقط…"
                    disabled={busy}
                  />
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={busy || !followUp.trim()}
                    onClick={() => void runEvaluate(followUp)}
                  >
                    إرسال سؤال المتابعة
                  </Button>
                </div>

                <Button
                  type="button"
                  className="w-full"
                  disabled={busy}
                  onClick={() => void runSubmit()}
                >
                  {submitting ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : null}
                  تسليم الاختبار والتقييم
                </Button>
              </div>
            ) : null}

            {error ? (
              <p className="text-[0.6875rem] text-destructive">{error}</p>
            ) : null}
          </div>
        )}
      </div>
    </div>
  );
}
