"use client";

import { Loader2, X } from "lucide-react";
import { useCallback, useEffect, useId, useState } from "react";

import {
  AssessmentPdfAssignmentPanel,
  fileToPdfDataUrl,
} from "@/components/admin/assessments/assessment-pdf-assignment-panel";
import { AssessmentSchemaNotReadyBanner } from "@/components/admin/assessments/assessment-schema-not-ready-banner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  adminMessageForAssessmentError,
  checkAssessmentFileDownloadable,
  getLessonAssessment,
  isAssessmentSchemaNotReadyError,
  updateLessonAssessment,
  uploadAssessmentAssignmentFiles,
  type AdminAssessmentRecord,
} from "@/lib/admin-assessment-api";
import {
  ADMIN_ASSESSMENT_PDF_MISSING_WARNING,
  adminPdfAssessmentDefaultDeliveryMode,
  validatePdfAssessmentEnable,
} from "@/lib/admin-assessment-ui";

type FormState = {
  isEnabled: boolean;
  title: string;
  description: string;
  assignmentInstructions: string;
  selfEvaluationEnabled: boolean;
  geminiEvaluationEnabled: boolean;
  geminiMaxEvaluationsPerStudent: number;
};

function emptyForm(lessonTitle: string): FormState {
  return {
    isEnabled: false,
    title: `اختبار: ${lessonTitle}`,
    description: "",
    assignmentInstructions: "",
    selfEvaluationEnabled: true,
    geminiEvaluationEnabled: false,
    geminiMaxEvaluationsPerStudent: 2,
  };
}

function fromAssessment(
  a: AdminAssessmentRecord | null,
  lessonTitle: string,
): FormState {
  if (!a) return emptyForm(lessonTitle);
  return {
    isEnabled: a.isEnabled,
    title: a.title,
    description: a.description ?? "",
    assignmentInstructions: a.assignmentInstructions ?? "",
    selfEvaluationEnabled: a.selfEvaluationEnabled,
    geminiEvaluationEnabled: a.geminiEvaluationEnabled ?? false,
    geminiMaxEvaluationsPerStudent: a.geminiMaxEvaluationsPerStudent ?? 2,
  };
}

export function LessonQuizSettingsDrawer({
  open,
  onClose,
  lessonId,
  lessonTitle,
}: {
  open: boolean;
  onClose: () => void;
  lessonId: string;
  lessonTitle: string;
}): React.ReactElement | null {
  const titleId = useId();
  const [form, setForm] = useState<FormState>(() => emptyForm(lessonTitle));
  const [assessment, setAssessment] = useState<AdminAssessmentRecord | null>(
    null,
  );
  const [pendingFiles, setPendingFiles] = useState<File[]>([]);
  const [filesVersion, setFilesVersion] = useState(0);
  const [hasDownloadableFile, setHasDownloadableFile] = useState(false);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [schemaNotReady, setSchemaNotReady] = useState(false);

  const load = useCallback(async (): Promise<void> => {
    setLoading(true);
    setError(null);
    setSchemaNotReady(false);
    try {
      const data = await getLessonAssessment(lessonId);
      setAssessment(data.assessment);
      setForm(fromAssessment(data.assessment, lessonTitle));
      setPendingFiles([]);
    } catch (e) {
      if (isAssessmentSchemaNotReadyError(e)) {
        setSchemaNotReady(true);
        return;
      }
      setError(adminMessageForAssessmentError(e));
    } finally {
      setLoading(false);
    }
  }, [lessonId, lessonTitle]);

  useEffect(() => {
    if (!open) return;
    void load();
  }, [open, load]);

  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent): void {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [open, onClose]);

  async function onSave(): Promise<void> {
    setSuccess(null);
    const enableError = validatePdfAssessmentEnable({
      isEnabled: form.isEnabled,
      hasExistingPdf: hasDownloadableFile || Boolean(assessment?.hasAssignmentPdf),
      hasPendingFile: pendingFiles.length > 0,
    });
    if (enableError) {
      setError(enableError);
      return;
    }

    setSaving(true);
    setError(null);
    try {
      const deliveryMode = adminPdfAssessmentDefaultDeliveryMode();
      const willHavePdf =
        hasDownloadableFile ||
        Boolean(assessment?.hasAssignmentPdf) ||
        pendingFiles.length > 0;

      const first = await updateLessonAssessment(lessonId, {
        title: form.title.trim() || undefined,
        description: form.description.trim() ? form.description.trim() : null,
        deliveryMode,
        assignmentInstructions: form.assignmentInstructions.trim() || null,
        selfEvaluationEnabled: form.selfEvaluationEnabled,
        geminiEvaluationEnabled: form.geminiEvaluationEnabled,
        geminiMaxEvaluationsPerStudent: form.geminiMaxEvaluationsPerStudent,
        requiresStudentConfirmation: false,
        blocksLessonCompletion: false,
        isRequiredForCourseProgress: false,
        isEnabled: form.isEnabled && willHavePdf && pendingFiles.length === 0 ? true : false,
      });

      let current = first.assessment;

      if (pendingFiles.length > 0) {
        const uploaded = await uploadAssessmentAssignmentFiles(current.id, {
          files: await Promise.all(
            pendingFiles.map(async (file) => ({
              fileBase64: await fileToPdfDataUrl(file),
              fileName: file.name,
            })),
          ),
        });
        const available = uploaded.files.find(
          (file) => file.status === "available" && file.id,
        );
        const downloadable = available?.id
          ? await checkAssessmentFileDownloadable(current.id, available.id)
          : false;
        setPendingFiles([]);
        setFilesVersion((version) => version + 1);
        if (!uploaded.hasAssignmentFiles || !downloadable) {
          setAssessment(current);
          setError(ADMIN_ASSESSMENT_PDF_MISSING_WARNING);
          await load();
          return;
        }
        setHasDownloadableFile(true);
      }

      if (form.isEnabled) {
        const second = await updateLessonAssessment(lessonId, {
          title: form.title.trim() || undefined,
          description: form.description.trim()
            ? form.description.trim()
            : null,
          deliveryMode,
          assignmentInstructions: form.assignmentInstructions.trim() || null,
          selfEvaluationEnabled: form.selfEvaluationEnabled,
          geminiEvaluationEnabled: form.geminiEvaluationEnabled,
          geminiMaxEvaluationsPerStudent: form.geminiMaxEvaluationsPerStudent,
          requiresStudentConfirmation: false,
          blocksLessonCompletion: false,
          isRequiredForCourseProgress: false,
          isEnabled: true,
        });
        current = second.assessment;
      }

      setAssessment(current);
      setForm(fromAssessment(current, lessonTitle));
      setPendingFiles([]);
      setFilesVersion((version) => version + 1);
      setSuccess(
        first.created ? "تم إنشاء اختبار الدرس وحفظه." : "تم حفظ الاختبار.",
      );
      await load();
    } catch (e) {
      if (isAssessmentSchemaNotReadyError(e)) {
        setSchemaNotReady(true);
        return;
      }
      setError(adminMessageForAssessmentError(e));
    } finally {
      setSaving(false);
    }
  }

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[70] flex justify-end bg-heading/40 backdrop-blur-[1px]"
      role="presentation"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        dir="rtl"
        className="flex h-full w-full max-w-lg flex-col overflow-hidden border-s border-border bg-card shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-2 border-b border-border/80 px-4 py-3">
          <div>
            <h2 id={titleId} className="text-sm font-bold text-heading">
              اختبار الدرس PDF
            </h2>
            <p className="mt-0.5 text-[0.6875rem] text-muted-foreground">
              {lessonTitle}
            </p>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-8 w-8 p-0"
            onClick={onClose}
            aria-label="إغلاق"
          >
            <X className="h-4 w-4" />
          </Button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto px-4 py-4">
          <p className="text-xs leading-relaxed text-muted-foreground">
            ارفع ملف PDF لتعليمات اختبار هذا الدرس. يظهر للطالب مع برومت المدقق
            العام.
          </p>

          {schemaNotReady ? <AssessmentSchemaNotReadyBanner /> : null}

          {loading ? (
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
              جارٍ التحميل…
            </p>
          ) : null}

          {!schemaNotReady && !loading ? (
            <>
              <div className="grid gap-3">
                <label className="flex items-center gap-2 text-sm text-heading">
                  <input
                    type="checkbox"
                    checked={form.isEnabled}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, isEnabled: e.target.checked }))
                    }
                  />
                  تفعيل اختبار الدرس
                </label>

                <div className="space-y-1.5">
                  <Label htmlFor="lesson-quiz-title">عنوان الاختبار</Label>
                  <Input
                    id="lesson-quiz-title"
                    value={form.title}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, title: e.target.value }))
                    }
                    className="rounded-xl"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="lesson-quiz-desc">الوصف</Label>
                  <Textarea
                    id="lesson-quiz-desc"
                    value={form.description}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, description: e.target.value }))
                    }
                    className="min-h-[60px] rounded-xl"
                  />
                </div>

                <AssessmentPdfAssignmentPanel
                  assessment={assessment}
                  label="ملفات الاختبار"
                  assignmentInstructions={form.assignmentInstructions}
                  selfEvaluationEnabled={form.selfEvaluationEnabled}
                  geminiEvaluationEnabled={form.geminiEvaluationEnabled}
                  geminiMaxEvaluationsPerStudent={
                    form.geminiMaxEvaluationsPerStudent
                  }
                  pendingFiles={pendingFiles}
                  filesVersion={filesVersion}
                  onInstructionsChange={(value) =>
                    setForm((f) => ({ ...f, assignmentInstructions: value }))
                  }
                  onSelfEvaluationChange={(value) =>
                    setForm((f) => ({ ...f, selfEvaluationEnabled: value }))
                  }
                  onGeminiEvaluationChange={(value) =>
                    setForm((f) => ({ ...f, geminiEvaluationEnabled: value }))
                  }
                  onGeminiMaxEvaluationsChange={(value) =>
                    setForm((f) => ({
                      ...f,
                      geminiMaxEvaluationsPerStudent: value,
                    }))
                  }
                  onPendingFilesChange={setPendingFiles}
                  onAvailabilityChange={setHasDownloadableFile}
                  showGlobalPromptButton={false}
                />
              </div>

              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  className="rounded-xl"
                  disabled={saving}
                  onClick={() => void onSave()}
                >
                  {saving ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : null}
                  حفظ الاختبار
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  className="rounded-xl"
                  disabled={saving}
                  onClick={() => void load()}
                >
                  إعادة تحميل
                </Button>
              </div>

              {error ? (
                <p className="text-xs text-destructive">{error}</p>
              ) : null}
              {success ? (
                <p className="text-xs text-emerald-700">{success}</p>
              ) : null}
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}
