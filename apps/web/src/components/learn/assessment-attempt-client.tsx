"use client";

import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Circle,
  Clock,
  Loader2,
} from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";

import { AssessmentErrorState } from "@/components/learn/assessment-error-state";
import { AssessmentResultModal } from "@/components/learn/assessment-result-modal";
import { STUDENT_CONTENT_PAD } from "@/components/student/student-dashboard-ui";
import { Button } from "@/components/ui/button";
import {
  ASSESSMENT_TIMER_EXPIRED_MESSAGE,
  ASSESSMENT_UNAVAILABLE_STUDENT_MESSAGE,
  fetchAssessmentAttempt,
  fetchAssessmentAttemptResult,
  isAssessmentSchemaNotReadyError,
  submitAssessmentAttempt,
  studentMessageForAssessmentError,
  type StudentAssessmentAttemptPayload,
  type StudentAssessmentQuestionPublic,
  type StudentAssessmentResult,
} from "@/lib/student-assessment-api";
import {
  answersMapToSubmitPayload,
  assessmentAttemptStatusLabelAr,
  assessmentScopeLabelAr,
  countAnsweredQuestions,
  formatRemainingSeconds,
  initAttemptAnswersMap,
  selectSingleChoiceAnswer,
} from "@/lib/student-assessment-ui";
import {
  StudentApiError,
  invalidateStudentDataCache,
} from "@/lib/student-client-api";
import { cn } from "@/lib/utils";

function isInProgressStatus(status: string): boolean {
  return status === "IN_PROGRESS";
}

export function AssessmentAttemptClient({
  courseSlug,
  attemptId,
}: {
  courseSlug: string;
  attemptId: string;
}): React.ReactElement {
  const learnHref = `/learn/${encodeURIComponent(courseSlug)}`;

  const [payload, setPayload] = useState<StudentAssessmentAttemptPayload | null>(
    null,
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [schemaUnavailable, setSchemaUnavailable] = useState(false);
  const [answers, setAnswers] = useState<Record<string, string[]>>({});
  const [currentIndex, setCurrentIndex] = useState(0);
  const [remainingSeconds, setRemainingSeconds] = useState<number | null>(null);
  const [timerExpired, setTimerExpired] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [confirmSubmit, setConfirmSubmit] = useState(false);
  const [resultOpen, setResultOpen] = useState(false);
  const [resultLoading, setResultLoading] = useState(false);
  const [resultError, setResultError] = useState<string | null>(null);
  const [result, setResult] = useState<StudentAssessmentResult | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadAttempt = useCallback(async (): Promise<void> => {
    setLoading(true);
    setError(null);
    setSchemaUnavailable(false);
    try {
      const data = await fetchAssessmentAttempt(attemptId);
      setPayload(data);
      setAnswers(initAttemptAnswersMap(data.questions, data.answers));
      setCurrentIndex(0);
      setSubmitError(null);
      setConfirmSubmit(false);

      if (
        isInProgressStatus(data.status) &&
        data.remainingSeconds != null
      ) {
        setRemainingSeconds(data.remainingSeconds);
        setTimerExpired(data.remainingSeconds <= 0);
      } else {
        setRemainingSeconds(null);
        setTimerExpired(false);
      }

      if (!isInProgressStatus(data.status)) {
        setNotice(
          data.status === "EXPIRED"
            ? ASSESSMENT_TIMER_EXPIRED_MESSAGE
            : "هذه المحاولة لم تعد جارية. يمكنك عرض النتيجة إن توفّرت.",
        );
      } else {
        setNotice(null);
      }
    } catch (e) {
      setPayload(null);
      if (isAssessmentSchemaNotReadyError(e)) {
        setSchemaUnavailable(true);
        return;
      }
      setError(studentMessageForAssessmentError(e));
    } finally {
      setLoading(false);
    }
  }, [attemptId]);

  useEffect(() => {
    void loadAttempt();
  }, [loadAttempt]);

  // Display countdown from server-provided remainingSeconds snapshot (UX only).
  useEffect(() => {
    if (!payload || !isInProgressStatus(payload.status)) return;
    if (payload.remainingSeconds == null) return;
    if (timerExpired) return;

    const id = window.setInterval(() => {
      setRemainingSeconds((prev) => {
        if (prev == null) return prev;
        if (prev <= 1) {
          setTimerExpired(true);
          setNotice(ASSESSMENT_TIMER_EXPIRED_MESSAGE);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => window.clearInterval(id);
  }, [
    payload?.attemptId,
    payload?.status,
    payload?.remainingSeconds,
    timerExpired,
  ]);

  useEffect(() => {
    if (!timerExpired || !payload || !isInProgressStatus(payload.status)) {
      return;
    }
    const t = window.setTimeout(() => {
      void loadAttempt();
    }, 600);
    return () => window.clearTimeout(t);
  }, [timerExpired]); // eslint-disable-line react-hooks/exhaustive-deps -- one reload when timer hits zero


  const questions = payload?.questions ?? [];
  const questionIds = useMemo(() => questions.map((q) => q.id), [questions]);
  const currentQuestion: StudentAssessmentQuestionPublic | null =
    questions[currentIndex] ?? null;
  const answeredCount = countAnsweredQuestions(answers, questionIds);
  const canEdit =
    Boolean(payload && isInProgressStatus(payload.status)) && !timerExpired;
  const submitDisabled =
    !canEdit || submitting || questions.length === 0 || timerExpired;

  function selectChoice(questionId: string, choiceId: string): void {
    if (!canEdit) return;
    setAnswers((prev) => selectSingleChoiceAnswer(prev, questionId, choiceId));
  }

  async function openResult(): Promise<void> {
    setResultOpen(true);
    setResultLoading(true);
    setResultError(null);
    try {
      const data = await fetchAssessmentAttemptResult(attemptId);
      setResult(data);
    } catch (e) {
      setResultError(studentMessageForAssessmentError(e));
    } finally {
      setResultLoading(false);
    }
  }

  async function doSubmit(): Promise<void> {
    if (!payload || submitDisabled) return;
    setSubmitting(true);
    setSubmitError(null);
    setConfirmSubmit(false);
    try {
      const body = answersMapToSubmitPayload(answers, questionIds);
      await submitAssessmentAttempt(attemptId, body);
      invalidateStudentDataCache();
      await loadAttempt();
      await openResult();
    } catch (e) {
      if (
        e instanceof StudentApiError &&
        (e.code === "ATTEMPT_EXPIRED" || e.code === "ATTEMPT_NOT_IN_PROGRESS")
      ) {
        setSubmitError(e.message);
        await loadAttempt();
      } else {
        setSubmitError(studentMessageForAssessmentError(e));
      }
    } finally {
      setSubmitting(false);
    }
  }

  function requestSubmit(): void {
    if (submitDisabled) return;
    const unanswered = questions.length - answeredCount;
    if (unanswered > 0) {
      setConfirmSubmit(true);
      return;
    }
    void doSubmit();
  }

  if (loading && !payload) {
    return (
      <div
        className={cn(
          "mx-auto flex w-full max-w-3xl items-center justify-center gap-2 py-16 text-sm text-muted-foreground",
          STUDENT_CONTENT_PAD,
        )}
      >
        <Loader2 className="h-5 w-5 animate-spin" aria-hidden />
        جارٍ تحميل الاختبار…
      </div>
    );
  }

  if (schemaUnavailable) {
    return (
      <div
        className={cn(
          "mx-auto w-full max-w-lg space-y-4 py-10",
          STUDENT_CONTENT_PAD,
        )}
      >
        <AssessmentErrorState message={ASSESSMENT_UNAVAILABLE_STUDENT_MESSAGE} />
        <Button asChild size="sm" variant="outline">
          <Link href={learnHref}>العودة لصفحة التعلّم</Link>
        </Button>
      </div>
    );
  }

  if (error && !payload) {
    return (
      <div
        className={cn(
          "mx-auto w-full max-w-lg space-y-4 py-10",
          STUDENT_CONTENT_PAD,
        )}
      >
        <div className="rounded-2xl border border-red-200 bg-red-50/90 p-6 text-sm text-red-900">
          <p className="font-semibold">تعذّر فتح المحاولة</p>
          <p className="mt-2">{error}</p>
          <div className="mt-4 flex flex-wrap gap-2">
            <Button type="button" variant="outline" onClick={() => void loadAttempt()}>
              إعادة المحاولة
            </Button>
            <Button asChild variant="ghost">
              <Link href={learnHref}>العودة لصفحة التعلّم</Link>
            </Button>
          </div>
        </div>
      </div>
    );
  }

  if (!payload) {
    return (
      <div className={cn("mx-auto w-full max-w-lg py-10", STUDENT_CONTENT_PAD)}>
        <AssessmentErrorState message="المحاولة غير متاحة." />
      </div>
    );
  }

  const scopeLabel = assessmentScopeLabelAr(payload.scope);
  const statusLabel = assessmentAttemptStatusLabelAr(payload.status);

  return (
    <div
      className={cn(
        "mx-auto w-full max-w-4xl space-y-3 pb-10 pt-4",
        STUDENT_CONTENT_PAD,
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button asChild variant="ghost" size="sm" className="h-8 px-0 text-xs">
          <Link href={learnHref}>← العودة لصفحة التعلّم</Link>
        </Button>
        {!isInProgressStatus(payload.status) ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-8 text-xs"
            onClick={() => void openResult()}
          >
            عرض النتيجة
          </Button>
        ) : null}
      </div>

      <header className="rounded-2xl border border-border/80 bg-card p-4 shadow-sm ring-1 ring-border/50">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[0.6875rem] font-semibold text-primary">
              {scopeLabel}
            </p>
            <h1 className="mt-1 text-balance text-lg font-bold text-heading md:text-xl">
              {payload.assessment.title}
            </h1>
            <p className="mt-1.5 text-xs text-muted-foreground">
              الحالة:{" "}
              <span className="font-semibold text-heading">{statusLabel}</span>
              {" · "}
              المحاولة رقم {payload.attempt.attemptNumber}
              {" · "}
              درجة النجاح {payload.assessment.passingScore}%
            </p>
          </div>
          {remainingSeconds != null && isInProgressStatus(payload.status) ? (
            <div
              className={cn(
                "flex items-center gap-2 rounded-xl border px-3 py-2 text-sm font-bold tabular-nums",
                timerExpired || remainingSeconds <= 60
                  ? "border-destructive/40 bg-destructive/5 text-destructive"
                  : "border-primary/25 bg-primary/[0.06] text-heading",
              )}
              aria-live="polite"
            >
              <Clock className="h-4 w-4 shrink-0" aria-hidden />
              {formatRemainingSeconds(remainingSeconds)}
            </div>
          ) : null}
        </div>
        <p className="mt-3 text-[0.6875rem] text-muted-foreground">
          تمت الإجابة على {answeredCount} من {questions.length} سؤال
        </p>
      </header>

      {notice ? <AssessmentErrorState message={notice} /> : null}

      {questions.length === 0 ? (
        <AssessmentErrorState message="لا توجد أسئلة في هذه المحاولة." />
      ) : (
        <div className="lg:grid lg:grid-cols-[minmax(0,200px)_1fr] lg:items-start lg:gap-4">
          <nav
            aria-label="أسئلة الاختبار"
            className="mb-3 rounded-2xl border border-border/80 bg-card p-3 shadow-sm ring-1 ring-border/50 lg:mb-0"
          >
            <p className="mb-2 text-[0.6875rem] font-bold text-heading">
              الأسئلة
            </p>
            <ul className="flex flex-wrap gap-1.5 lg:flex-col">
              {questions.map((q, idx) => {
                const answered = (answers[q.id]?.length ?? 0) > 0;
                const active = idx === currentIndex;
                return (
                  <li key={q.id}>
                    <button
                      type="button"
                      onClick={() => setCurrentIndex(idx)}
                      className={cn(
                        "flex w-full items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-start text-xs transition",
                        active
                          ? "border-primary/40 bg-primary/[0.08] font-semibold text-heading"
                          : "border-transparent hover:border-border/60 hover:bg-muted/40",
                      )}
                    >
                      {answered ? (
                        <CheckCircle2
                          className="h-3.5 w-3.5 shrink-0 text-emerald-600"
                          aria-hidden
                        />
                      ) : (
                        <Circle
                          className="h-3 w-3 shrink-0 text-muted-foreground/50"
                          aria-hidden
                        />
                      )}
                      السؤال {idx + 1}
                    </button>
                  </li>
                );
              })}
            </ul>
          </nav>

          <div className="space-y-3">
            {currentQuestion ? (
              <QuestionCard
                index={currentIndex}
                total={questions.length}
                question={currentQuestion}
                selectedChoiceId={answers[currentQuestion.id]?.[0] ?? null}
                disabled={!canEdit}
                onSelect={(choiceId) =>
                  selectChoice(currentQuestion.id, choiceId)
                }
              />
            ) : null}

            <div className="flex flex-col gap-2 rounded-2xl border border-border/80 bg-card px-3 py-3 shadow-sm ring-1 ring-border/50 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-8 text-xs"
                  disabled={currentIndex <= 0}
                  onClick={() => setCurrentIndex((i) => Math.max(0, i - 1))}
                >
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden />
                  السابق
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-8 text-xs"
                  disabled={currentIndex >= questions.length - 1}
                  onClick={() =>
                    setCurrentIndex((i) =>
                      Math.min(questions.length - 1, i + 1),
                    )
                  }
                >
                  التالي
                  <ArrowLeft className="h-3.5 w-3.5" aria-hidden />
                </Button>
              </div>

              {isInProgressStatus(payload.status) ? (
                <Button
                  type="button"
                  size="sm"
                  className="h-8 text-xs shadow-brand"
                  disabled={submitDisabled}
                  onClick={requestSubmit}
                >
                  {submitting ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      جارٍ التسليم…
                    </>
                  ) : (
                    "تسليم الاختبار"
                  )}
                </Button>
              ) : null}
            </div>

            {submitError ? (
              <p className="rounded-lg border border-destructive/25 bg-destructive/5 px-2.5 py-1.5 text-xs text-destructive">
                {submitError}
              </p>
            ) : null}

            {confirmSubmit ? (
              <div className="rounded-2xl border border-amber-200 bg-amber-50/80 p-4 text-xs text-amber-950">
                <p className="font-semibold">تأكيد التسليم</p>
                <p className="mt-1.5 leading-relaxed">
                  لم تُجب عن {questions.length - answeredCount} سؤال/أسئلة.
                  الأسئلة غير المُجابة ستُحتسب غير صحيحة. هل تريد التسليم الآن؟
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button
                    type="button"
                    size="sm"
                    className="h-8 text-xs"
                    disabled={submitting}
                    onClick={() => void doSubmit()}
                  >
                    نعم، تسليم الآن
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-8 text-xs"
                    onClick={() => setConfirmSubmit(false)}
                  >
                    إلغاء
                  </Button>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      )}

      <AssessmentResultModal
        open={resultOpen}
        onClose={() => setResultOpen(false)}
        loading={resultLoading}
        error={resultError}
        result={result}
      />
    </div>
  );
}

function QuestionCard({
  index,
  total,
  question,
  selectedChoiceId,
  disabled,
  onSelect,
}: {
  index: number;
  total: number;
  question: StudentAssessmentQuestionPublic;
  selectedChoiceId: string | null;
  disabled: boolean;
  onSelect: (choiceId: string) => void;
}): React.ReactElement {
  const typeLabel =
    question.questionType === "TRUE_FALSE" ? "صح / خطأ" : "اختيار من متعدد";

  return (
    <section className="rounded-2xl border border-border/80 bg-card p-4 shadow-sm ring-1 ring-border/50 md:p-5">
      <div className="flex flex-wrap items-center gap-2 text-[0.6875rem] text-muted-foreground">
        <span>
          السؤال {index + 1} من {total}
        </span>
        <span className="rounded bg-muted px-1.5 py-0.5 font-medium">
          {typeLabel}
        </span>
        <span className="rounded bg-secondary px-1.5 py-0.5 font-semibold text-secondary-foreground">
          {question.points} نقطة
        </span>
      </div>
      <h2 className="mt-3 text-base font-bold leading-relaxed text-heading md:text-lg">
        {question.questionText}
      </h2>
      <fieldset className="mt-4 space-y-2" disabled={disabled}>
        <legend className="sr-only">اختر إجابة واحدة</legend>
        {question.choices.map((choice) => {
          const checked = selectedChoiceId === choice.id;
          return (
            <label
              key={choice.id}
              className={cn(
                "flex cursor-pointer items-start gap-2.5 rounded-xl border px-3 py-2.5 text-sm transition",
                checked
                  ? "border-primary/40 bg-primary/[0.07] ring-1 ring-primary/20"
                  : "border-border/70 hover:border-border hover:bg-muted/30",
                disabled && "cursor-not-allowed opacity-70",
              )}
            >
              <input
                type="radio"
                className="mt-1 h-4 w-4 accent-[hsl(var(--primary))]"
                name={`q-${question.id}`}
                value={choice.id}
                checked={checked}
                disabled={disabled}
                onChange={() => onSelect(choice.id)}
              />
              <span className="min-w-0 flex-1 leading-relaxed text-foreground">
                {choice.choiceText}
              </span>
            </label>
          );
        })}
      </fieldset>
    </section>
  );
}
