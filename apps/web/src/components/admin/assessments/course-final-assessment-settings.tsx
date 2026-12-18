"use client";

import { Loader2, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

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
  getCourseFinalAssessment,
  isAssessmentSchemaNotReadyError,
  updateCourseFinalAssessment,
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

const EMPTY: FormState = {
  isEnabled: false,
  title: "الاختبار النهائي",
  description: "",
  assignmentInstructions: "",
  selfEvaluationEnabled: true,
  geminiEvaluationEnabled: false,
  geminiMaxEvaluationsPerStudent: 2,
};

function fromAssessment(a: AdminAssessmentRecord | null): FormState {
  if (!a) return EMPTY;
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

export function CourseFinalAssessmentSettings({
  courseId,
}: {
  courseId: string;
}): React.ReactElement {
  const [form, setForm] = useState<FormState>(EMPTY);
  const [assessment, setAssessment] = useState<AdminAssessmentRecord | null>(
    null,
  );
  const [pendingFiles, setPendingFiles] = useState<File[]>([]);
  const [filesVersion, setFilesVersion] = useState(0);
  const [hasDownloadableFile, setHasDownloadableFile] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [schemaNotReady, setSchemaNotReady] = useState(false);

  const load = useCallback(async (): Promise<void> => {
    setLoading(true);
    setError(null);
    setSchemaNotReady(false);
    try {
      const data = await getCourseFinalAssessment(courseId);
      setAssessment(data.assessment);
      setForm(fromAssessment(data.assessment));
      setPendingFiles([]);
    } catch (e) {
      if (isAssessmentSchemaNotReadyError(e)) {
        setSchemaNotReady(true);
        setAssessment(null);
        return;
      }
      setError(adminMessageForAssessmentError(e));
    } finally {
      setLoading(false);
    }
  }, [courseId]);

  useEffect(() => {
    void load();
  }, [load]);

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
      const enableNow = form.isEnabled && willHavePdf;

      const first = await updateCourseFinalAssessment(courseId, {
        title: form.title.trim() || undefined,
        description: form.description.trim() ? form.description.trim() : null,
        deliveryMode,
        assignmentInstructions: form.assignmentInstructions.trim() || null,
        selfEvaluationEnabled: form.selfEvaluationEnabled,
        geminiEvaluationEnabled: form.geminiEvaluationEnabled,
        geminiMaxEvaluationsPerStudent: form.geminiMaxEvaluationsPerStudent,
        requiresStudentConfirmation: false,
        isEnabled: enableNow && pendingFiles.length === 0 ? true : false,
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
        const second = await updateCourseFinalAssessment(courseId, {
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
          isEnabled: true,
        });
        current = second.assessment;
      }

      setAssessment(current);
      setForm(fromAssessment(current));
      setPendingFiles([]);
      setFilesVersion((version) => version + 1);
      setSuccess(
        first.created ? "تم إنشاء الاختبار النهائي وحفظه." : "تم حفظ الاختبار.",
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

  if (schemaNotReady) {
    return <AssessmentSchemaNotReadyBanner />;
  }

  return (
    <section className="space-y-4 rounded-2xl border border-border/70 bg-card p-4 shadow-sm ring-1 ring-border/60 md:p-5">
      <div>
        <h2 className="text-base font-bold text-heading">
          الاختبار النهائي للكورس
        </h2>
        <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
          ارفع ملف PDF يحتوي على تعليمات الاختبار النهائي. سيظهر للطلاب مع
          برومت المدقق العام.
        </p>
      </div>

      {loading ? (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          جارٍ التحميل…
        </p>
      ) : (
        <>
          <div className="grid gap-3 md:grid-cols-2">
            <label className="flex items-center gap-2 text-sm text-heading md:col-span-2">
              <input
                type="checkbox"
                checked={form.isEnabled}
                onChange={(e) =>
                  setForm((f) => ({ ...f, isEnabled: e.target.checked }))
                }
              />
              تفعيل الاختبار النهائي
            </label>

            <div className="space-y-1.5 md:col-span-2">
              <Label htmlFor="final-title">عنوان الاختبار</Label>
              <Input
                id="final-title"
                value={form.title}
                onChange={(e) =>
                  setForm((f) => ({ ...f, title: e.target.value }))
                }
                className="rounded-xl"
              />
            </div>

            <div className="space-y-1.5 md:col-span-2">
              <Label htmlFor="final-desc">الوصف</Label>
              <Textarea
                id="final-desc"
                value={form.description}
                onChange={(e) =>
                  setForm((f) => ({ ...f, description: e.target.value }))
                }
                className="min-h-[70px] rounded-xl"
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
            />
          </div>

          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              className="rounded-xl"
              disabled={saving}
              onClick={() => void onSave()}
            >
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              حفظ الاختبار
            </Button>
            <Button
              type="button"
              variant="outline"
              className="rounded-xl"
              disabled={saving || loading}
              onClick={() => void load()}
            >
              <RefreshCw className="h-4 w-4" />
              إعادة تحميل
            </Button>
          </div>

          {error ? <p className="text-xs text-destructive">{error}</p> : null}
          {success ? (
            <p className="text-xs text-emerald-700">{success}</p>
          ) : null}
        </>
      )}
    </section>
  );
}
