"use client";

import { AssessmentStatusCard } from "@/components/learn/assessment-status-card";
import type { StudentAssessmentProgressItem } from "@/lib/student-assessment-api";

export function LessonQuizCard({
  item,
  busy,
  actionError,
  onStart,
  onContinue,
  onViewResult,
}: {
  item: StudentAssessmentProgressItem;
  busy?: boolean;
  actionError?: string | null;
  onStart?: () => void;
  onContinue?: () => void;
  onViewResult?: () => void;
}): React.ReactElement {
  return (
    <AssessmentStatusCard
      kind="lesson_quiz"
      title="اختبار الدرس"
      item={item}
      busy={busy}
      actionError={actionError}
      onStart={onStart}
      onContinue={onContinue}
      onViewResult={onViewResult}
    />
  );
}
