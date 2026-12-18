import type {
  AssessmentDeliveryModeInput,
  AssessmentQuestionTypeInput,
} from "@studyhouse/shared";

import type {
  AdminAssessmentPdfStatus,
  AdminAssessmentRecord,
} from "@/lib/admin-assessment-api";

export type DraftChoice = {
  id?: string;
  choiceText: string;
  isCorrect: boolean;
  sortOrder: number;
};

export function assessmentDeliveryModeLabelAr(
  mode: AssessmentDeliveryModeInput,
): string {
  return mode === "PDF_ASSIGNMENT"
    ? "ملف PDF + برومت تقييم"
    : "أسئلة داخل المنصة";
}

/** Admin UX is PDF-only; MCQ builder stays hidden even if QUIZ rows exist. */
export function shouldShowAssessmentQuestionBuilder(
  _mode?: AssessmentDeliveryModeInput,
): boolean {
  return false;
}

export function isAdminAssessmentUiPdfOnly(): boolean {
  return true;
}

export function adminPdfAssessmentDefaultDeliveryMode(): AssessmentDeliveryModeInput {
  return "PDF_ASSIGNMENT";
}

export function canEnablePdfAssessment(input: {
  hasExistingPdf: boolean;
  hasPendingFile: boolean;
}): boolean {
  return input.hasExistingPdf || input.hasPendingFile;
}

export function validatePdfAssessmentEnable(input: {
  isEnabled: boolean;
  hasExistingPdf: boolean;
  hasPendingFile: boolean;
}): string | null {
  if (!input.isEnabled) return null;
  if (canEnablePdfAssessment(input)) return null;
  return "ارفع ملف PDF قبل تفعيل الاختبار.";
}

export const ADMIN_ASSESSMENT_PDF_MISSING_WARNING =
  "ملف الاختبار غير متوفر حالياً، يرجى إعادة رفع الملف.";

export const ADMIN_ASSIGNMENT_FILES_EMPTY = "لم يتم رفع أي ملفات بعد";

export const ADMIN_ASSIGNMENT_FILES_PARTIAL_MISSING =
  "بعض الملفات غير متوفرة، يرجى إعادة رفعها.";

/** missing = every listed file is missing; partial = some can still be downloaded. */
export function adminAssignmentFilesBanner(
  files: Array<{ status: "available" | "missing" }>,
): "missing" | "partial" | null {
  if (files.length === 0) return null;
  const missing = files.filter((file) => file.status === "missing").length;
  if (missing === 0) return null;
  if (missing === files.length) return "missing";
  return "partial";
}

/** Resolves the admin PDF state; falls back to hasAssignmentPdf for older API responses. */
export function adminAssessmentPdfState(
  assessment:
    | Pick<
        AdminAssessmentRecord,
        "hasAssignmentPdf" | "assignmentPdfStatus" | "assignmentPdfOriginalName"
      >
    | null
    | undefined,
): AdminAssessmentPdfStatus {
  if (!assessment) return "none";
  if (assessment.assignmentPdfStatus) return assessment.assignmentPdfStatus;
  if (assessment.hasAssignmentPdf) return "available";
  return assessment.assignmentPdfOriginalName ? "missing" : "none";
}

export function formatAssessmentFileSize(bytes: number | null): string {
  if (bytes == null || !Number.isFinite(bytes) || bytes < 0) return "—";
  if (bytes < 1024) return `${bytes} بايت`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} كيلوبايت`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} ميجابايت`;
}

export function validatePassingScore(value: number): string | null {
  if (!Number.isFinite(value) || !Number.isInteger(value)) {
    return "درجة النجاح يجب أن تكون عدداً صحيحاً.";
  }
  if (value < 0 || value > 100) {
    return "درجة النجاح يجب أن تكون بين 0 و 100.";
  }
  return null;
}

export function validateMaxAttempts(value: number): string | null {
  if (!Number.isFinite(value) || !Number.isInteger(value)) {
    return "عدد المحاولات يجب أن يكون عدداً صحيحاً.";
  }
  if (value < 1) {
    return "عدد المحاولات يجب أن يكون 1 على الأقل.";
  }
  if (value > 50) {
    return "عدد المحاولات كبير جداً (الحد 50).";
  }
  return null;
}

export function validateTimeLimitMinutes(
  value: number | null | undefined,
): string | null {
  if (value == null) return null;
  if (!Number.isFinite(value) || !Number.isInteger(value)) {
    return "مدة الاختبار يجب أن تكون عدداً صحيحاً بالدقائق.";
  }
  if (value < 1) {
    return "مدة الاختبار يجب أن تكون موجبة إن وُجدت.";
  }
  if (value > 600) {
    return "مدة الاختبار كبيرة جداً (الحد 600 دقيقة).";
  }
  return null;
}

export function validateQuestionDraft(input: {
  questionText: string;
  questionType: AssessmentQuestionTypeInput;
  points: number;
  choices: DraftChoice[];
}): string | null {
  if (input.questionText.trim().length < 2) {
    return "نص السؤال قصير جداً.";
  }
  if (!Number.isInteger(input.points) || input.points < 1) {
    return "النقاط يجب أن تكون موجبة.";
  }

  const choices = input.choices.filter((c) => c.choiceText.trim().length > 0);
  const correctCount = choices.filter((c) => c.isCorrect).length;

  if (input.questionType === "TRUE_FALSE") {
    if (choices.length !== 2) {
      return "سؤال صح/خطأ يتطلب خيارين بالضبط.";
    }
  } else if (choices.length < 2) {
    return "يجب إضافة خيارين على الأقل.";
  }

  if (correctCount !== 1) {
    return "يجب تحديد خيار صحيح واحد بالضبط.";
  }

  return null;
}

export function defaultTrueFalseChoices(): DraftChoice[] {
  return [
    { choiceText: "صح", isCorrect: true, sortOrder: 0 },
    { choiceText: "خطأ", isCorrect: false, sortOrder: 1 },
  ];
}

export function defaultMultipleChoiceChoices(): DraftChoice[] {
  return [
    { choiceText: "", isCorrect: true, sortOrder: 0 },
    { choiceText: "", isCorrect: false, sortOrder: 1 },
  ];
}

export function totalPointsForQuestions(
  questions: Array<{ isActive: boolean; points: number }>,
): number {
  return questions
    .filter((q) => q.isActive)
    .reduce((sum, q) => sum + q.points, 0);
}

export function markCorrectChoice(
  choices: DraftChoice[],
  index: number,
): DraftChoice[] {
  return choices.map((c, i) => ({ ...c, isCorrect: i === index }));
}

export type AdminAttemptStatusLabel =
  | "IN_PROGRESS"
  | "SUBMITTED"
  | "PASSED"
  | "FAILED"
  | "EXPIRED"
  | "CANCELLED";

export function adminAttemptStatusLabelAr(status: string): string {
  switch (status) {
    case "IN_PROGRESS":
      return "قيد التنفيذ";
    case "SUBMITTED":
      return "تم التسليم";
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

export function adminAttemptPassedLabelAr(
  passed: boolean | null | undefined,
): string {
  if (passed === true) return "ناجح";
  if (passed === false) return "راسب";
  return "غير محسوم";
}

export function adminAssessmentScopeLabelAr(
  scope: "LESSON_QUIZ" | "COURSE_FINAL" | string,
): string {
  if (scope === "COURSE_FINAL") return "اختبار نهائي";
  if (scope === "LESSON_QUIZ") return "اختبار درس";
  return scope;
}

export type AdminOverrideActionUi =
  | "MARK_PASSED"
  | "MARK_FAILED"
  | "GRANT_EXTRA_ATTEMPT"
  | "CANCEL_ATTEMPT"
  | "MARK_COURSE_COMPLETED";

export function adminOverrideActionLabelAr(
  action: AdminOverrideActionUi,
): string {
  switch (action) {
    case "MARK_PASSED":
      return "اعتبار المحاولة ناجحة";
    case "MARK_FAILED":
      return "اعتبار المحاولة راسبة";
    case "CANCEL_ATTEMPT":
      return "إلغاء المحاولة";
    case "MARK_COURSE_COMPLETED":
      return "إكمال الكورس يدويًا";
    case "GRANT_EXTRA_ATTEMPT":
      return "منح محاولة إضافية";
    default:
      return action;
  }
}

export function adminOverrideWarningAr(action: AdminOverrideActionUi): string {
  switch (action) {
    case "MARK_PASSED":
      return "سيتم اعتبار هذه المحاولة ناجحة وقد يؤثر ذلك على حالة إكمال الكورس.";
    case "MARK_FAILED":
      return "سيتم اعتبار هذه المحاولة راسبة ولن يتم إكمال الكورس بناءً عليها.";
    case "MARK_COURSE_COMPLETED":
      return "سيتم إكمال الكورس يدويًا لهذا الطالب. يجب استخدام هذا الخيار فقط عند وجود سبب إداري واضح.";
    case "CANCEL_ATTEMPT":
      return "سيتم إلغاء المحاولة الجارية ولن يستطيع الطالب إكمالها.";
    case "GRANT_EXTRA_ATTEMPT":
      return "منح محاولة إضافية غير مفعّل بعد في هذه النسخة وقد يُرفض من الخادم.";
    default:
      return "";
  }
}

export const ADMIN_OVERRIDE_REASON_MIN_LENGTH = 10;

export function validateAdminOverrideReason(reason: string): string | null {
  const trimmed = reason.trim();
  if (trimmed.length < ADMIN_OVERRIDE_REASON_MIN_LENGTH) {
    return `سبب الإجراء مطلوب ويجب أن يكون واضحاً (على الأقل ${ADMIN_OVERRIDE_REASON_MIN_LENGTH} أحرف).`;
  }
  return null;
}

export function buildAssessmentAttemptsQueryString(input: {
  studentId?: string;
  status?: string;
  passed?: string;
  dateFrom?: string;
  dateTo?: string;
  page?: number;
  limit?: number;
}): string {
  const params = new URLSearchParams();
  if (input.studentId?.trim()) params.set("studentId", input.studentId.trim());
  if (input.status) params.set("status", input.status);
  if (input.passed) params.set("passed", input.passed);
  if (input.dateFrom) params.set("dateFrom", input.dateFrom);
  if (input.dateTo) params.set("dateTo", input.dateTo);
  if (input.page != null) params.set("page", String(input.page));
  if (input.limit != null) params.set("limit", String(input.limit));
  const qs = params.toString();
  return qs ? `?${qs}` : "";
}

export function formatAdminDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("ar-EG", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}
