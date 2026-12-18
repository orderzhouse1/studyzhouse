"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";

import { AssessmentErrorState } from "@/components/learn/assessment-error-state";
import { AssessmentResultModal } from "@/components/learn/assessment-result-modal";
import { CourseFinalAssessmentCard } from "@/components/learn/course-final-assessment-card";
import { LessonQuizCard } from "@/components/learn/lesson-quiz-card";
import { PdfAssignmentAssessmentCard } from "@/components/learn/pdf-assignment-assessment-card";
import {
  ASSESSMENT_UNAVAILABLE_STUDENT_MESSAGE,
  fetchAssessmentAttemptResult,
  fetchCourseAssessmentsProgress,
  fetchCourseFinalAssessmentDetail,
  fetchLessonAssessmentDetail,
  isAssessmentSchemaNotReadyError,
  startAssessmentAttempt,
  studentMessageForAssessmentError,
  type StudentAssessmentProgress,
  type StudentAssessmentProgressItem,
  type StudentAssessmentResult,
} from "@/lib/student-assessment-api";
import {
  assessmentAttemptHref,
  mapAssessmentBlockersToArabic,
  shouldShowCourseFinalCard,
  shouldShowLessonQuizCard,
  shouldShowPdfAssignmentCard,
} from "@/lib/student-assessment-ui";
import { invalidateStudentDataCache } from "@/lib/student-client-api";

type ActionKey = string;

export function LearnAssessmentsPanel({
  courseId,
  courseSlug,
  currentLessonId,
  refreshKey = 0,
  onFinalAssessmentChange,
}: {
  courseId: string;
  courseSlug: string;
  currentLessonId: string;
  /** Increment after lesson completion so progress reloads. */
  refreshKey?: number;
  onFinalAssessmentChange?: (
    item: StudentAssessmentProgressItem | null,
  ) => void;
}): React.ReactElement | null {
  const router = useRouter();
  const [progress, setProgress] = useState<StudentAssessmentProgress | null>(
    null,
  );
  const [schemaUnavailable, setSchemaUnavailable] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [passingScore, setPassingScore] = useState<number | null>(null);
  const [busyKey, setBusyKey] = useState<ActionKey | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [resultOpen, setResultOpen] = useState(false);
  const [resultLoading, setResultLoading] = useState(false);
  const [resultError, setResultError] = useState<string | null>(null);
  const [result, setResult] = useState<StudentAssessmentResult | null>(null);

  const loadProgress = useCallback(async (): Promise<void> => {
    setLoadError(null);
    setSchemaUnavailable(false);
    try {
      const data = await fetchCourseAssessmentsProgress(courseId);
      setProgress(data);
    } catch (e) {
      setProgress(null);
      if (isAssessmentSchemaNotReadyError(e)) {
        setSchemaUnavailable(true);
        onFinalAssessmentChange?.(null);
        return;
      }
      // Soft-fail: page remains usable without assessment cards.
      setLoadError(studentMessageForAssessmentError(e));
      onFinalAssessmentChange?.(null);
    }
  }, [courseId, onFinalAssessmentChange]);

  useEffect(() => {
    void loadProgress();
  }, [loadProgress, refreshKey]);

  const lessonItem = useMemo(() => {
    if (!progress) return undefined;
    return progress.lessonAssessments.find(
      (a) => a.lessonId === currentLessonId && a.isEnabled,
    );
  }, [progress, currentLessonId]);

  const finalItem = progress?.courseFinalAssessment ?? null;
  const showFinal = shouldShowCourseFinalCard(finalItem);

  useEffect(() => {
    onFinalAssessmentChange?.(showFinal && finalItem ? finalItem : null);
  }, [showFinal, finalItem, onFinalAssessmentChange]);

  useEffect(() => {
    if (
      !shouldShowCourseFinalCard(finalItem) ||
      shouldShowPdfAssignmentCard(finalItem)
    ) {
      setPassingScore(null);
      return;
    }
    let cancelled = false;
    void fetchCourseFinalAssessmentDetail(courseId)
      .then((detail) => {
        if (!cancelled && detail.assessment) {
          setPassingScore(detail.assessment.passingScore);
        }
      })
      .catch(() => {
        if (!cancelled) setPassingScore(null);
      });
    return () => {
      cancelled = true;
    };
  }, [courseId, finalItem?.assessmentId, finalItem?.isEnabled]);

  async function handleStart(
    item: StudentAssessmentProgressItem,
    key: ActionKey,
  ): Promise<void> {
    setBusyKey(key);
    setActionError(null);
    setNotice(null);
    try {
      const started = await startAssessmentAttempt(item.assessmentId);
      invalidateStudentDataCache();
      await loadProgress();
      setNotice(null);
      // Navigate straight into Phase 4B attempt screen.
      router.push(assessmentAttemptHref(courseSlug, started.attemptId));
    } catch (e) {
      setActionError(studentMessageForAssessmentError(e));
    } finally {
      setBusyKey(null);
    }
  }

  function handleContinue(
    item: StudentAssessmentProgressItem,
  ): void {
    const attemptId = item.inProgressAttemptId;
    if (!attemptId) {
      setActionError("لا توجد محاولة جارية.");
      return;
    }
    setNotice(null);
    router.push(assessmentAttemptHref(courseSlug, attemptId));
  }

  async function resolveLatestAttemptId(
    item: StudentAssessmentProgressItem,
  ): Promise<string | null> {
    if (item.inProgressAttemptId) return item.inProgressAttemptId;
    if (item.scope === "LESSON_QUIZ" && item.lessonId) {
      const detail = await fetchLessonAssessmentDetail(item.lessonId);
      return detail.latestAttempt?.id ?? null;
    }
    const detail = await fetchCourseFinalAssessmentDetail(courseId);
    return detail.latestAttempt?.id ?? null;
  }

  async function handleViewResult(
    item: StudentAssessmentProgressItem,
    key: ActionKey,
  ): Promise<void> {
    setBusyKey(key);
    setActionError(null);
    setResultError(null);
    setResult(null);
    setResultOpen(true);
    setResultLoading(true);
    try {
      const attemptId = await resolveLatestAttemptId(item);
      if (!attemptId) {
        setResultError("لا توجد محاولة سابقة لعرض نتيجتها.");
        return;
      }
      const data = await fetchAssessmentAttemptResult(attemptId);
      setResult(data);
    } catch (e) {
      setResultError(studentMessageForAssessmentError(e));
    } finally {
      setResultLoading(false);
      setBusyKey(null);
    }
  }

  if (schemaUnavailable) {
    return (
      <AssessmentErrorState message={ASSESSMENT_UNAVAILABLE_STUDENT_MESSAGE} />
    );
  }

  const showLesson = shouldShowLessonQuizCard(lessonItem);

  if (!showLesson && !showFinal && !loadError && !notice) {
    return null;
  }

  const blockersAr = progress
    ? mapAssessmentBlockersToArabic(progress.blockers)
    : [];

  return (
    <div className="space-y-3">
      {loadError ? <AssessmentErrorState message={loadError} /> : null}
      {notice ? (
        <p className="rounded-xl border border-sky-200/90 bg-sky-50/80 px-3 py-2 text-[0.6875rem] leading-relaxed text-sky-950">
          {notice}
        </p>
      ) : null}

      {showLesson && lessonItem ? (
        shouldShowPdfAssignmentCard(lessonItem) ? (
          <PdfAssignmentAssessmentCard item={lessonItem} />
        ) : (
          <LessonQuizCard
          item={lessonItem}
          busy={busyKey === `lesson:${lessonItem.assessmentId}`}
          actionError={
            busyKey?.startsWith("lesson:") || actionError
              ? actionError
              : null
          }
          onStart={() =>
            void handleStart(lessonItem, `lesson:${lessonItem.assessmentId}`)
          }
          onContinue={() => handleContinue(lessonItem)}
          onViewResult={() =>
            void handleViewResult(
              lessonItem,
              `lesson-result:${lessonItem.assessmentId}`,
            )
          }
          />
        )
      ) : null}

      {showFinal && finalItem ? (
        shouldShowPdfAssignmentCard(finalItem) ? (
          <PdfAssignmentAssessmentCard item={finalItem} />
        ) : (
          <CourseFinalAssessmentCard
          item={finalItem}
          passingScore={passingScore}
          blockers={
            finalItem.uiStatus === "locked" || finalItem.isLocked
              ? blockersAr
              : undefined
          }
          busy={busyKey === `final:${finalItem.assessmentId}`}
          actionError={
            busyKey?.startsWith("final") || actionError ? actionError : null
          }
          onStart={() =>
            void handleStart(finalItem, `final:${finalItem.assessmentId}`)
          }
          onContinue={() => handleContinue(finalItem)}
          onViewResult={() =>
            void handleViewResult(
              finalItem,
              `final-result:${finalItem.assessmentId}`,
            )
          }
          />
        )
      ) : null}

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
