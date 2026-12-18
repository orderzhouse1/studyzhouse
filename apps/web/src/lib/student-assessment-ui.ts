import type { StudentAssessmentUiStatus } from "@studyhouse/shared";

import type { StudentAssessmentProgressItem } from "@/lib/student-assessment-api";

export type AssessmentCardKind = "lesson_quiz" | "course_final";

export type AssessmentPrimaryAction =
  | "start"
  | "continue"
  | "view_result"
  | "disabled";

const BLOCKER_LABELS_AR: Record<string, string> = {
  REQUIRED_LESSONS_INCOMPLETE: "أكمل الدروس المطلوبة أولاً.",
  REQUIRED_LESSON_QUIZZES_INCOMPLETE:
    "أكمل اختبارات الدروس المطلوبة أولاً.",
  COURSE_FINAL_NOT_PASSED: "يجب اجتياز الاختبار النهائي.",
};

export function assessmentStatusMessageAr(
  kind: AssessmentCardKind,
  uiStatus: StudentAssessmentUiStatus,
): string {
  if (kind === "lesson_quiz") {
    switch (uiStatus) {
      case "locked":
        return "هذا الاختبار غير متاح بعد.";
      case "available":
        return "اختبار الدرس متاح الآن.";
      case "passed":
        return "تم اجتياز اختبار الدرس.";
      case "failed":
        return "لم يتم اجتياز الاختبار. يمكنك المحاولة مرة أخرى إذا كانت لديك محاولات متاحة.";
      case "in_progress":
        return "لديك محاولة جارية.";
      case "exhausted_attempts":
        return "استنفدت جميع المحاولات المتاحة لهذا الاختبار.";
      case "disabled":
        return "اختبار الدرس غير مفعّل حالياً.";
      case "not_configured":
        return "لا يوجد اختبار مُعد لهذا الدرس.";
      default:
        return "حالة الاختبار غير معروفة.";
    }
  }

  switch (uiStatus) {
    case "locked":
      return "أكمل الدروس المطلوبة واختبارات الدروس المطلوبة أولاً لفتح الاختبار النهائي.";
    case "available":
      return "الاختبار النهائي متاح الآن.";
    case "passed":
      return "تم اجتياز الاختبار النهائي.";
    case "failed":
      return "لم يتم اجتياز الاختبار النهائي. يمكنك المحاولة مرة أخرى إذا كانت لديك محاولات متاحة.";
    case "in_progress":
      return "لديك محاولة اختبار نهائي جارية.";
    case "exhausted_attempts":
      return "استنفدت جميع محاولات الاختبار النهائي.";
    case "disabled":
      return "الاختبار النهائي غير مفعّل حالياً.";
    case "not_configured":
      return "لا يوجد اختبار نهائي مُعد لهذا الكورس.";
    default:
      return "حالة الاختبار غير معروفة.";
  }
}

export function resolveAssessmentPrimaryAction(
  item: Pick<
    StudentAssessmentProgressItem,
    "uiStatus" | "isLocked" | "attemptsRemaining" | "inProgressAttemptId"
  >,
): AssessmentPrimaryAction {
  if (item.uiStatus === "in_progress" || item.inProgressAttemptId) {
    return "continue";
  }
  if (
    item.uiStatus === "passed" ||
    item.uiStatus === "failed" ||
    item.uiStatus === "exhausted_attempts"
  ) {
    return "view_result";
  }
  if (
    item.isLocked ||
    item.uiStatus === "locked" ||
    item.uiStatus === "disabled" ||
    item.uiStatus === "not_configured"
  ) {
    return "disabled";
  }
  if (item.uiStatus === "available" && item.attemptsRemaining > 0) {
    return "start";
  }
  if (item.uiStatus === "available") {
    return "start";
  }
  return "disabled";
}

export function assessmentPrimaryActionLabelAr(
  kind: AssessmentCardKind,
  action: AssessmentPrimaryAction,
): string {
  if (action === "continue") return "متابعة المحاولة";
  if (action === "view_result") return "عرض النتيجة";
  if (kind === "course_final") {
    return action === "start" ? "بدء الاختبار النهائي" : "غير متاح";
  }
  return action === "start" ? "بدء الاختبار" : "غير متاح";
}

export function mapAssessmentBlockersToArabic(blockers: string[]): string[] {
  return blockers.map((code) => BLOCKER_LABELS_AR[code] ?? code);
}

export function shouldShowLessonQuizCard(
  item: StudentAssessmentProgressItem | undefined,
): item is StudentAssessmentProgressItem {
  return Boolean(item && item.isEnabled && item.uiStatus !== "not_configured");
}

/**
 * Final assessment must be fully hidden until unlock (required lessons complete).
 * Never show locked / unavailable final cards or messages.
 */
export function shouldShowCourseFinalCard(
  item: StudentAssessmentProgressItem | null | undefined,
): item is StudentAssessmentProgressItem {
  return Boolean(
    item &&
      item.isEnabled &&
      item.uiStatus !== "not_configured" &&
      item.uiStatus !== "locked" &&
      item.uiStatus !== "disabled" &&
      !item.isLocked,
  );
}

export function shouldShowPdfAssignmentCard(
  item: StudentAssessmentProgressItem | null | undefined,
): boolean {
  if (
    !item ||
    item.deliveryMode !== "PDF_ASSIGNMENT" ||
    !item.isEnabled ||
    item.uiStatus === "not_configured"
  ) {
    return false;
  }
  // Course final PDF: hide completely while locked.
  if (item.scope === "COURSE_FINAL") {
    return shouldShowCourseFinalCard(item);
  }
  return true;
}

export const ASSESSMENT_ASSIGNMENT_FILE_MISSING = "ASSESSMENT_ASSIGNMENT_FILE_MISSING";
export const STUDENT_ASSIGNMENT_FILE_MISSING_MESSAGE = "ملف الاختبار غير متوفر حالياً.";

export const STUDENT_ASSIGNMENT_FILES_PENDING_MESSAGE =
  "سيتاح التسليم بعد توفر ملفات الاختبار.";

export type StudentVisibleAssignmentFile = {
  id: string | null;
  originalFileName: string;
  label: string | null;
  size?: number | null;
};

/** Students only get download actions for files the API marked downloadable. */
export function studentVisibleAssignmentFiles(input: {
  assignmentFiles?: StudentVisibleAssignmentFile[] | null;
  hasAssignmentPdf?: boolean;
  failedFileKeys?: string[];
}): StudentVisibleAssignmentFile[] {
  const source =
    input.assignmentFiles ??
    (input.hasAssignmentPdf
      ? [{ id: null, originalFileName: "ملف الاختبار", label: null }]
      : []);
  const failed = new Set(input.failedFileKeys ?? []);
  return source.filter((file) => !failed.has(file.id ?? "legacy"));
}

export type PdfAssignmentFileActions = {
  showDownload: boolean;
  showUnavailableMessage: boolean;
  /** Without the file the student cannot do the work, so a first submission is blocked. */
  submitDisabledForMissingFile: boolean;
};

/** Never returns both a download action and the unavailable message. */
export function pdfAssignmentFileActions(input: {
  hasAssignmentPdf: boolean | undefined;
  downloadFailedAsMissing: boolean;
  hasSubmission: boolean;
  assignmentFiles?: StudentVisibleAssignmentFile[] | null;
  failedFileKeys?: string[];
}): PdfAssignmentFileActions {
  const usingList = input.assignmentFiles != null;
  const fileAvailable = usingList
    ? studentVisibleAssignmentFiles({
        assignmentFiles: input.assignmentFiles,
        failedFileKeys: input.failedFileKeys,
      }).length > 0
    : Boolean(input.hasAssignmentPdf) && !input.downloadFailedAsMissing;
  return {
    showDownload: fileAvailable,
    showUnavailableMessage: !fileAvailable,
    submitDisabledForMissingFile: !fileAvailable && !input.hasSubmission,
  };
}

export function copyableAssessmentPrompt(
  promptText: string | null | undefined,
): string | null {
  const text = promptText?.trim();
  return text ? text : null;
}

/** True when PDF card title should be disambiguated from the quiz final card. */
export function shouldDisambiguateFinalAssignmentTitle(
  hasFinalAssessmentCard: boolean,
  hasFinalAssignmentPdf: boolean,
): boolean {
  return hasFinalAssessmentCard && hasFinalAssignmentPdf;
}

export function assessmentAttemptHref(
  courseSlug: string,
  attemptId: string,
): string {
  return `/learn/${encodeURIComponent(courseSlug)}/assessments/${encodeURIComponent(attemptId)}`;
}

/** Result UI must not invent correct answers; only show review when API returned it. */
export function resultHasAnswerReview(
  review: { questions: unknown[] } | null | undefined,
): boolean {
  return Boolean(review && Array.isArray(review.questions) && review.questions.length > 0);
}

export function assessmentScopeLabelAr(
  scope: "LESSON_QUIZ" | "COURSE_FINAL",
): string {
  return scope === "COURSE_FINAL" ? "الاختبار النهائي" : "اختبار الدرس";
}

export function assessmentAttemptStatusLabelAr(status: string): string {
  switch (status) {
    case "IN_PROGRESS":
      return "جارية";
    case "SUBMITTED":
      return "مُرسلة";
    case "PASSED":
      return "ناجح";
    case "FAILED":
      return "راسب";
    case "EXPIRED":
      return "منتهية";
    case "CANCELLED":
      return "ملغاة";
    default:
      return status;
  }
}

export function formatRemainingSeconds(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  if (h > 0) {
    return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export function initAttemptAnswersMap(
  questions: Array<{ id: string }>,
  saved: Array<{ questionId: string; selectedChoiceIds: string[] }>,
): Record<string, string[]> {
  const map: Record<string, string[]> = {};
  for (const q of questions) {
    map[q.id] = [];
  }
  for (const ans of saved) {
    if (!(ans.questionId in map)) continue;
    map[ans.questionId] = [...ans.selectedChoiceIds].slice(0, 1);
  }
  return map;
}

export function selectSingleChoiceAnswer(
  current: Record<string, string[]>,
  questionId: string,
  choiceId: string,
): Record<string, string[]> {
  return {
    ...current,
    [questionId]: [choiceId],
  };
}

export function countAnsweredQuestions(
  answers: Record<string, string[]>,
  questionIds: string[],
): number {
  return questionIds.filter((id) => (answers[id]?.length ?? 0) > 0).length;
}

export function answersMapToSubmitPayload(
  answers: Record<string, string[]>,
  questionIds: string[],
): Array<{ questionId: string; selectedChoiceIds: string[] }> {
  return questionIds
    .filter((id) => (answers[id]?.length ?? 0) === 1)
    .map((id) => ({
      questionId: id,
      selectedChoiceIds: [answers[id]![0]!],
    }));
}

/** Public question payloads must never carry isCorrect / correctChoiceIds. */
export function publicQuestionLeaksCorrectness(question: unknown): boolean {
  if (!question || typeof question !== "object") return false;
  const q = question as Record<string, unknown>;
  if ("isCorrect" in q || "correctChoiceIds" in q || "explanation" in q) {
    return true;
  }
  const choices = q.choices;
  if (!Array.isArray(choices)) return false;
  return choices.some(
    (c) =>
      c &&
      typeof c === "object" &&
      ("isCorrect" in (c as object) || "correctChoiceIds" in (c as object)),
  );
}
