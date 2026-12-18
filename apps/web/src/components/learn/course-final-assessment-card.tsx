"use client";

import { AssessmentStatusCard } from "@/components/learn/assessment-status-card";
import type { StudentAssessmentProgressItem } from "@/lib/student-assessment-api";

export function CourseFinalAssessmentCard({
  item,
  passingScore,
  blockers,
  busy,
  actionError,
  onStart,
  onContinue,
  onViewResult,
}: {
  item: StudentAssessmentProgressItem;
  passingScore?: number | null;
  blockers?: string[];
  busy?: boolean;
  actionError?: string | null;
  onStart?: () => void;
  onContinue?: () => void;
  onViewResult?: () => void;
}): React.ReactElement {
  return (
    <AssessmentStatusCard
      kind="course_final"
      title="الاختبار النهائي"
      item={item}
      passingScore={passingScore}
      blockers={blockers}
      busy={busy}
      actionError={actionError}
      onStart={onStart}
      onContinue={onContinue}
      onViewResult={onViewResult}
    />
  );
}
