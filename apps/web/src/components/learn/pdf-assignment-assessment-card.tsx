"use client";

import { CHATGPT_URL } from "@studyhouse/shared";
import {
  Check,
  Clipboard,
  Download,
  ExternalLink,
  FileText,
  Loader2,
  Sparkles,
  Upload,
} from "lucide-react";
import { useEffect, useState } from "react";

import { AssessmentGeminiAuditorModal } from "@/components/learn/assessment-gemini-auditor";
import { AssessmentSubmissionModal } from "@/components/learn/assessment-submission-modal";
import { Button } from "@/components/ui/button";
import {
  fetchAssessmentAuditorPrompt,
  getStudentGeminiCapability,
  studentAssessmentFileDownloadPath,
  studentAssessmentPdfDownloadPath,
  studentMessageForAssessmentError,
  type StudentAssessmentProgressItem,
  type StudentAssessmentSubmissionUiStatus,
} from "@/lib/student-assessment-api";
import {
  ASSESSMENT_ASSIGNMENT_FILE_MISSING,
  copyableAssessmentPrompt,
  pdfAssignmentFileActions,
  STUDENT_ASSIGNMENT_FILE_MISSING_MESSAGE,
  STUDENT_ASSIGNMENT_FILES_PENDING_MESSAGE,
  studentVisibleAssignmentFiles,
} from "@/lib/student-assessment-ui";

class PdfDownloadError extends Error {
  constructor(
    message: string,
    readonly code: string | null,
  ) {
    super(message);
  }
}

function fileNameFromDisposition(header: string | null): string | null {
  if (!header) return null;
  const encoded = /filename\*=UTF-8''([^;]+)/i.exec(header)?.[1];
  if (encoded) {
    try {
      return decodeURIComponent(encoded);
    } catch {
      // Fall through to the plain filename.
    }
  }
  return /filename="([^"]+)"/i.exec(header)?.[1] ?? null;
}

async function downloadProtectedPdf(
  assessmentId: string,
  file?: { id: string | null; originalFileName: string },
): Promise<void> {
  const path = file?.id
    ? studentAssessmentFileDownloadPath(assessmentId, file.id)
    : studentAssessmentPdfDownloadPath(assessmentId);
  const response = await fetch(`/api/v1${path}`, { credentials: "include" });
  if (!response.ok) {
    let message = "تعذّر تحميل ملف الاختبار.";
    let code: string | null = null;
    try {
      const body = (await response.json()) as {
        error?: { code?: string; message?: string };
      };
      if (body.error?.message) message = body.error.message;
      code = body.error?.code ?? null;
    } catch {
      // Ignore non-JSON error responses.
    }
    throw new PdfDownloadError(message, code);
  }
  const fileName =
    fileNameFromDisposition(response.headers.get("Content-Disposition")) ??
    "assignment.pdf";
  const url = URL.createObjectURL(await response.blob());
  try {
    const link = document.createElement("a");
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
  } finally {
    URL.revokeObjectURL(url);
  }
}

const SUBMISSION_STATUS_AR: Record<
  StudentAssessmentSubmissionUiStatus,
  string
> = {
  not_submitted: "لم يُسلَّم",
  submitted: "تم التسليم",
  under_review: "قيد المراجعة",
  reviewed: "تمت المراجعة",
  passed: "ناجح",
  failed: "راسب",
};

export function PdfAssignmentAssessmentCard({
  item,
}: {
  item: StudentAssessmentProgressItem;
}): React.ReactElement {
  const [promptText, setPromptText] = useState<string | null>(null);
  const [promptAvailable, setPromptAvailable] = useState(false);
  const [confirmed, setConfirmed] = useState(
    !item.requiresStudentConfirmation,
  );
  const [downloading, setDownloading] = useState(false);
  const [copying, setCopying] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [failedFileKeys, setFailedFileKeys] = useState<string[]>([]);
  const [submitOpen, setSubmitOpen] = useState(false);
  const [geminiOpen, setGeminiOpen] = useState(false);
  const [geminiLive, setGeminiLive] = useState(false);
  const [submissionStatus, setSubmissionStatus] =
    useState<StudentAssessmentSubmissionUiStatus>(
      (item.submissionStatus as StudentAssessmentSubmissionUiStatus) ??
        "not_submitted",
    );
  const locked = item.isLocked || item.uiStatus === "locked";
  const available = !locked && item.isEnabled;

  useEffect(() => {
    if (!item.selfEvaluationEnabled) return;
    let cancelled = false;
    void getStudentGeminiCapability(item.assessmentId)
      .then((cap) => {
        if (cancelled) return;
        setGeminiLive(cap.enabled);
        if (cap.enabled) return;
        return fetchAssessmentAuditorPrompt().then((data) => {
          if (cancelled) return;
          setPromptText(data.promptText);
          setPromptAvailable(data.available);
        });
      })
      .catch((e) => {
        if (!cancelled) setError(studentMessageForAssessmentError(e));
      });
    return () => {
      cancelled = true;
    };
  }, [item.selfEvaluationEnabled, item.assessmentId]);

  async function download(file: {
    id: string | null;
    originalFileName: string;
  }): Promise<void> {
    setDownloading(true);
    setError(null);
    try {
      await downloadProtectedPdf(item.assessmentId, file);
    } catch (e) {
      if (
        e instanceof PdfDownloadError &&
        e.code === ASSESSMENT_ASSIGNMENT_FILE_MISSING
      ) {
        setFailedFileKeys((keys) => [...keys, file.id ?? "legacy"]);
        return;
      }
      setError(e instanceof Error ? e.message : "تعذّر تحميل ملف الاختبار.");
    } finally {
      setDownloading(false);
    }
  }

  async function copyPrompt(): Promise<void> {
    const prompt = copyableAssessmentPrompt(promptText);
    if (!prompt) {
      setError("برومت التقييم غير متاح حالياً.");
      return;
    }
    setCopying(true);
    setError(null);
    try {
      await navigator.clipboard.writeText(prompt);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      setError("تعذّر نسخ البرومت. انسخه يدوياً من المتصفح.");
    } finally {
      setCopying(false);
    }
  }

  const actionsDisabled = locked || !confirmed;
  const hasSubmission = submissionStatus !== "not_submitted";
  const visibleFiles = studentVisibleAssignmentFiles({
    assignmentFiles: item.assignmentFiles,
    hasAssignmentPdf: item.hasAssignmentPdf,
    failedFileKeys,
  });
  const fileActions = pdfAssignmentFileActions({
    hasAssignmentPdf: item.hasAssignmentPdf,
    downloadFailedAsMissing: failedFileKeys.includes("legacy"),
    hasSubmission,
    assignmentFiles: item.assignmentFiles,
    failedFileKeys,
  });

  return (
    <section className="rounded-2xl border border-primary/25 bg-primary/[0.04] p-4 shadow-sm ring-1 ring-primary/15">
      <div className="flex items-start gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
          <FileText className="h-5 w-5" aria-hidden />
        </div>
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-bold text-heading">{item.title}</h3>
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
            {geminiLive
              ? "حمّل ملف الاختبار، أنجز المطلوب، ثم افتح المدقق الذكي لتقييم إجابتك داخل المنصة وسلّم النتيجة."
              : "حمّل ملف الاختبار، أنجز المطلوب، ثم استخدم برومت المدقق لتقييم عملك، وأخيراً سلّم الحل ونتيجة التقييم."}
          </p>
          {item.assignmentInstructions ? (
            <p className="mt-2 whitespace-pre-wrap rounded-xl border border-border/60 bg-background/70 p-3 text-xs leading-relaxed text-heading/85">
              {item.assignmentInstructions}
            </p>
          ) : null}

          {item.requiresStudentConfirmation ? (
            <label className="mt-3 flex items-start gap-2 text-xs text-heading">
              <input
                type="checkbox"
                checked={confirmed}
                disabled={locked}
                onChange={(e) => setConfirmed(e.target.checked)}
                className="mt-0.5"
              />
              أؤكد أنني قرأت تعليمات الاختبار وفهمت المطلوب.
            </label>
          ) : null}

          {hasSubmission ? (
            <p className="mt-2 text-[0.6875rem] font-medium text-emerald-700">
              حالة التسليم: {SUBMISSION_STATUS_AR[submissionStatus]}
            </p>
          ) : null}

          {visibleFiles.length > 0 ? (
            <div className="mt-3 space-y-1.5">
              <p className="text-[0.6875rem] font-semibold text-heading">ملفات الاختبار</p>
              <ul className="space-y-1">
                {visibleFiles.map((file, index) => (
                  <li
                    key={file.id ?? `legacy-${index}`}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/60 bg-background/70 px-2.5 py-1.5"
                  >
                    <span className="min-w-0 truncate text-xs text-heading">
                      {file.label || file.originalFileName}
                    </span>
                    <Button
                      type="button"
                      size="sm"
                      disabled={actionsDisabled || downloading}
                      onClick={() => void download(file)}
                    >
                      {downloading ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Download className="h-3.5 w-3.5" />
                      )}
                      تحميل
                    </Button>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          <div className="mt-3 flex flex-wrap gap-2">

            {item.selfEvaluationEnabled && geminiLive ? (
              <Button
                type="button"
                size="sm"
                disabled={
                  actionsDisabled || fileActions.submitDisabledForMissingFile
                }
                onClick={() => setGeminiOpen(true)}
              >
                <Sparkles className="h-3.5 w-3.5" />
                المدقق الذكي
              </Button>
            ) : null}

            {item.selfEvaluationEnabled && !geminiLive ? (
              <>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={
                    actionsDisabled ||
                    copying ||
                    !promptAvailable ||
                    !copyableAssessmentPrompt(promptText)
                  }
                  onClick={() => void copyPrompt()}
                >
                  {copied ? (
                    <Check className="h-3.5 w-3.5" />
                  ) : (
                    <Clipboard className="h-3.5 w-3.5" />
                  )}
                  {copied ? "تم النسخ" : "نسخ برومت المدقق"}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={actionsDisabled}
                  onClick={() =>
                    window.open(CHATGPT_URL, "_blank", "noopener,noreferrer")
                  }
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  فتح ChatGPT للتقييم
                </Button>
              </>
            ) : null}

            {available && !geminiLive ? (
              <Button
                type="button"
                size="sm"
                variant={hasSubmission ? "outline" : "default"}
                disabled={
                  actionsDisabled || fileActions.submitDisabledForMissingFile
                }
                onClick={() => setSubmitOpen(true)}
              >
                <Upload className="h-3.5 w-3.5" />
                {hasSubmission ? "عرض التسليم" : "تسليم الاختبار"}
              </Button>
            ) : null}

            {available && geminiLive && hasSubmission ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={actionsDisabled}
                onClick={() => setSubmitOpen(true)}
              >
                <Upload className="h-3.5 w-3.5" />
                عرض التسليم
              </Button>
            ) : null}
          </div>

          {fileActions.showUnavailableMessage ? (
            <p className="mt-2 text-[0.6875rem] text-amber-700">
              {STUDENT_ASSIGNMENT_FILE_MISSING_MESSAGE}
              {fileActions.submitDisabledForMissingFile && available
                ? ` ${STUDENT_ASSIGNMENT_FILES_PENDING_MESSAGE}`
                : ""}
            </p>
          ) : null}
          {locked && item.scope !== "COURSE_FINAL" ? (
            <p className="mt-2 text-[0.6875rem] text-amber-700">
              هذا الاختبار غير متاح بعد.
            </p>
          ) : null}
          {error ? (
            <p className="mt-2 text-[0.6875rem] text-destructive">{error}</p>
          ) : null}
        </div>
      </div>

      <AssessmentSubmissionModal
        open={submitOpen}
        assessmentId={item.assessmentId}
        assessmentTitle={item.title}
        onClose={() => setSubmitOpen(false)}
        onSaved={(submission) => {
          setSubmissionStatus(submission.uiStatus);
        }}
      />
      <AssessmentGeminiAuditorModal
        open={geminiOpen}
        assessmentId={item.assessmentId}
        assessmentTitle={item.title}
        onClose={() => setGeminiOpen(false)}
        onSubmitted={(status) => {
          setSubmissionStatus(status as StudentAssessmentSubmissionUiStatus);
        }}
      />
    </section>
  );
}
