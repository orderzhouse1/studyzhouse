"use client";

import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Download,
  FileText,
  FileUp,
  Loader2,
  Settings2,
  Trash2,
  X,
} from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

import { AssessmentAuditorPromptEditor } from "@/components/admin/assessments/assessment-auditor-prompt-editor";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  adminAssessmentFileDownloadPath,
  adminAssessmentPdfDownloadPath,
  deleteAssessmentAssignmentFile,
  listAssessmentAssignmentFiles,
  reorderAssessmentAssignmentFiles,
  updateAssessmentAssignmentFileLabel,
  type AdminAssessmentRecord,
  type AdminAssignmentFile,
} from "@/lib/admin-assessment-api";
import {
  ADMIN_ASSESSMENT_PDF_MISSING_WARNING,
  ADMIN_ASSIGNMENT_FILES_EMPTY,
  ADMIN_ASSIGNMENT_FILES_PARTIAL_MISSING,
  adminAssignmentFilesBanner,
  formatAssessmentFileSize,
} from "@/lib/admin-assessment-ui";

async function downloadPdf(path: string, fileName: string): Promise<void> {
  const response = await fetch(`/api/v1${path}`, { credentials: "include" });
  if (!response.ok) {
    let message = "تعذّر تحميل ملف PDF.";
    try {
      const body = (await response.json()) as { error?: { message?: string } };
      if (body.error?.message) message = body.error.message;
    } catch {
      // Ignore non-JSON error responses.
    }
    throw new Error(message);
  }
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

function uploadedLabel(iso: string | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("ar-EG");
}

export function AssessmentPdfAssignmentPanel({
  assessment,
  label = "ملفات الاختبار",
  assignmentInstructions,
  selfEvaluationEnabled,
  geminiEvaluationEnabled = false,
  geminiMaxEvaluationsPerStudent = 2,
  pendingFiles,
  filesVersion = 0,
  onInstructionsChange,
  onSelfEvaluationChange,
  onGeminiEvaluationChange,
  onGeminiMaxEvaluationsChange,
  onPendingFilesChange,
  onAvailabilityChange,
  showGlobalPromptButton = true,
}: {
  assessment: AdminAssessmentRecord | null;
  label?: string;
  assignmentInstructions: string;
  selfEvaluationEnabled: boolean;
  geminiEvaluationEnabled?: boolean;
  geminiMaxEvaluationsPerStudent?: number;
  pendingFiles: File[];
  filesVersion?: number;
  onInstructionsChange: (value: string) => void;
  onSelfEvaluationChange: (value: boolean) => void;
  onGeminiEvaluationChange?: (value: boolean) => void;
  onGeminiMaxEvaluationsChange?: (value: number) => void;
  onPendingFilesChange: (files: File[]) => void;
  onAvailabilityChange?: (hasDownloadableFile: boolean) => void;
  showGlobalPromptButton?: boolean;
}): React.ReactElement {
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<AdminAssignmentFile[]>([]);
  const [loadingFiles, setLoadingFiles] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [promptOpen, setPromptOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const onAvailabilityChangeRef = useRef(onAvailabilityChange);
  onAvailabilityChangeRef.current = onAvailabilityChange;

  useEffect(() => {
    if (!assessment?.id) {
      setFiles([]);
      onAvailabilityChangeRef.current?.(false);
      return;
    }
    let cancelled = false;
    setLoadingFiles(true);
    void listAssessmentAssignmentFiles(assessment.id)
      .then((data) => {
        if (cancelled) return;
        setFiles(data.files);
        onAvailabilityChangeRef.current?.(data.hasAssignmentFiles);
      })
      .catch((e) => {
        if (!cancelled) {
          setError(e instanceof Error ? e.message : "تعذّر تحميل الملفات.");
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingFiles(false);
      });
    return () => {
      cancelled = true;
    };
  }, [assessment?.id, filesVersion]);

  function addFiles(list: FileList | null): void {
    setError(null);
    if (!list?.length) return;
    const next = [...pendingFiles];
    for (const file of Array.from(list)) {
      const pdf =
        file.type === "application/pdf" ||
        file.name.toLowerCase().endsWith(".pdf");
      if (!pdf) {
        setError("يرجى اختيار ملفات PDF فقط.");
        continue;
      }
      next.push(file);
    }
    onPendingFilesChange(next);
    if (inputRef.current) inputRef.current.value = "";
  }

  async function download(file: AdminAssignmentFile): Promise<void> {
    if (!assessment?.id || file.status !== "available") return;
    setBusyId(file.id ?? "legacy");
    setError(null);
    try {
      const path = file.id
        ? adminAssessmentFileDownloadPath(assessment.id, file.id)
        : adminAssessmentPdfDownloadPath(assessment.id);
      await downloadPdf(path, file.label || file.originalFileName);
    } catch (e) {
      setError(e instanceof Error ? e.message : "تعذّر تحميل ملف PDF.");
    } finally {
      setBusyId(null);
    }
  }

  async function rename(file: AdminAssignmentFile, labelValue: string): Promise<void> {
    if (!assessment?.id || !file.id || !file.canRename) return;
    const next = labelValue.trim();
    if (next === (file.label ?? "")) return;
    setBusyId(file.id);
    setError(null);
    try {
      const data = await updateAssessmentAssignmentFileLabel(
        assessment.id,
        file.id,
        next || null,
      );
      setFiles(data.files);
      onAvailabilityChange?.(data.hasAssignmentFiles);
    } catch (e) {
      setError(e instanceof Error ? e.message : "تعذّر تحديث اسم الملف.");
    } finally {
      setBusyId(null);
    }
  }

  async function remove(file: AdminAssignmentFile): Promise<void> {
    if (!assessment?.id || !file.id || !file.canDelete) return;
    if (!window.confirm("حذف هذا الملف من الاختبار؟")) return;
    setBusyId(file.id);
    setError(null);
    try {
      const data = await deleteAssessmentAssignmentFile(assessment.id, file.id);
      setFiles(data.files);
      onAvailabilityChange?.(data.hasAssignmentFiles);
    } catch (e) {
      setError(e instanceof Error ? e.message : "تعذّر حذف الملف.");
    } finally {
      setBusyId(null);
    }
  }

  async function move(file: AdminAssignmentFile, direction: -1 | 1): Promise<void> {
    if (!assessment?.id || !file.id) return;
    const ids = files.flatMap((item) => (item.id ? [item.id] : []));
    const index = ids.indexOf(file.id);
    const target = index + direction;
    if (index < 0 || target < 0 || target >= ids.length) return;
    const next = ids.slice();
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved!);
    setBusyId(file.id);
    setError(null);
    try {
      const data = await reorderAssessmentAssignmentFiles(assessment.id, next);
      setFiles(data.files);
    } catch (e) {
      setError(e instanceof Error ? e.message : "تعذّر ترتيب الملفات.");
    } finally {
      setBusyId(null);
    }
  }

  const banner = adminAssignmentFilesBanner(files);
  const storedIds = files.flatMap((file) => (file.id ? [file.id] : []));

  return (
    <div className="space-y-4 rounded-xl border border-primary/20 bg-primary/[0.03] p-3 md:col-span-2">
      <div>
        <Label htmlFor={inputId}>{label}</Label>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <input
            id={inputId}
            ref={inputRef}
            type="file"
            accept="application/pdf,.pdf"
            multiple
            className="sr-only"
            onChange={(e) => addFiles(e.target.files)}
          />
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => inputRef.current?.click()}
          >
            <FileUp className="h-4 w-4" />
            {files.length > 0 || pendingFiles.length > 0
              ? "إضافة ملفات"
              : "رفع ملفات جديدة"}
          </Button>
        </div>

        {loadingFiles ? (
          <p className="mt-2 flex items-center gap-1.5 text-[0.6875rem] text-muted-foreground">
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            جاري تحميل الملفات…
          </p>
        ) : null}

        {!loadingFiles && files.length === 0 && pendingFiles.length === 0 ? (
          <p className="mt-2 text-[0.6875rem] text-amber-700">
            {ADMIN_ASSIGNMENT_FILES_EMPTY}
          </p>
        ) : null}

        {banner ? (
          <p className="mt-2 flex items-start gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-2 text-[0.6875rem] leading-relaxed text-amber-800">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
            <span>
              {banner === "missing"
                ? ADMIN_ASSESSMENT_PDF_MISSING_WARNING
                : ADMIN_ASSIGNMENT_FILES_PARTIAL_MISSING}
            </span>
          </p>
        ) : null}

        {files.length > 0 ? (
          <ul className="mt-2 space-y-2">
            {files.map((file, index) => {
              const key = file.id ?? `legacy-${index}`;
              const busy = busyId === (file.id ?? "legacy");
              return (
                <li
                  key={key}
                  className="rounded-xl border border-border/70 bg-background/80 p-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="flex min-w-0 items-center gap-1.5 text-xs text-heading">
                      <FileText className="h-3.5 w-3.5 shrink-0 text-primary" />
                      <span className="truncate">
                        {file.label || file.originalFileName}
                      </span>
                    </p>
                    <div className="flex flex-wrap items-center gap-1">
                      {file.status === "available" ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={busy}
                          onClick={() => void download(file)}
                        >
                          {busy ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Download className="h-3.5 w-3.5" />
                          )}
                          تحميل الملف
                        </Button>
                      ) : null}
                      {file.canDelete && file.id ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          disabled={busy}
                          onClick={() => void remove(file)}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          حذف الملف
                        </Button>
                      ) : null}
                      {file.id && storedIds.length > 1 ? (
                        <>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            disabled={busy || index === 0}
                            onClick={() => void move(file, -1)}
                            aria-label="تحريك للأعلى"
                          >
                            <ArrowUp className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            disabled={busy || index === files.length - 1}
                            onClick={() => void move(file, 1)}
                            aria-label="تحريك للأسفل"
                          >
                            <ArrowDown className="h-3.5 w-3.5" />
                          </Button>
                        </>
                      ) : null}
                    </div>
                  </div>
                  <p className="mt-1 text-[0.6875rem] text-muted-foreground">
                    {file.originalFileName} · {formatAssessmentFileSize(file.size)}
                    {uploadedLabel(file.createdAt)
                      ? ` · ${uploadedLabel(file.createdAt)}`
                      : ""}
                    {file.status === "missing" ? " · غير متوفر" : ""}
                  </p>
                  {file.canRename && file.id ? (
                    <Input
                      defaultValue={file.label ?? ""}
                      placeholder="اسم يظهر للطالب (اختياري)"
                      className="mt-2 h-8 rounded-lg text-xs"
                      onBlur={(e) => void rename(file, e.target.value)}
                    />
                  ) : null}
                </li>
              );
            })}
          </ul>
        ) : null}

        {pendingFiles.length > 0 ? (
          <ul className="mt-2 space-y-1">
            {pendingFiles.map((file, index) => (
              <li
                key={`${file.name}-${file.size}-${index}`}
                className="flex items-center justify-between gap-2 text-[0.6875rem] text-emerald-800"
              >
                <span className="flex min-w-0 items-center gap-1.5">
                  <FileText className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">
                    سيتم رفع: {file.name} · {formatAssessmentFileSize(file.size)} عند الحفظ
                  </span>
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() =>
                    onPendingFilesChange(pendingFiles.filter((_, i) => i !== index))
                  }
                >
                  <X className="h-3.5 w-3.5" />
                  إزالة
                </Button>
              </li>
            ))}
          </ul>
        ) : null}
      </div>

      <div className="space-y-1.5">
        <Label htmlFor={`${inputId}-instructions`}>تعليمات إضافية للطالب</Label>
        <Textarea
          id={`${inputId}-instructions`}
          value={assignmentInstructions}
          onChange={(e) => onInstructionsChange(e.target.value)}
          placeholder="اختياري — تظهر للطالب مع ملفات الاختبار"
          className="min-h-[80px] rounded-xl"
        />
      </div>

      <label className="flex items-center gap-2 text-sm text-heading">
        <input
          type="checkbox"
          checked={selfEvaluationEnabled}
          onChange={(e) => onSelfEvaluationChange(e.target.checked)}
        />
        إظهار برومت المدقق للطالب
      </label>

      {onGeminiEvaluationChange ? (
        <div className="space-y-2 rounded-xl border border-primary/20 bg-primary/[0.03] p-3">
          <label className="flex items-center gap-2 text-sm text-heading">
            <input
              type="checkbox"
              checked={geminiEvaluationEnabled}
              onChange={(e) => onGeminiEvaluationChange(e.target.checked)}
            />
            تفعيل المدقق الذكي (Gemini) لهذا الاختبار
          </label>
          <p className="text-[0.6875rem] text-muted-foreground">
            يستبدل مسار نسخ البرومت/ChatGPT بواجهة تقييم داخل StudyzHouse. يتطلب
            تفعيل العلم العام على الخادم ومفتاح API.
          </p>
          {onGeminiMaxEvaluationsChange ? (
            <label className="flex items-center gap-2 text-xs text-heading">
              الحد الأقصى للتقييمات لكل طالب
              <input
                type="number"
                min={1}
                max={20}
                value={geminiMaxEvaluationsPerStudent}
                onChange={(e) =>
                  onGeminiMaxEvaluationsChange(
                    Math.min(20, Math.max(1, Number(e.target.value) || 2)),
                  )
                }
                className="w-16 rounded-md border border-border bg-background px-2 py-1"
              />
            </label>
          ) : null}
        </div>
      ) : null}

      {showGlobalPromptButton ? (
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => setPromptOpen(true)}
        >
          <Settings2 className="h-4 w-4" />
          تعديل برومت المدقق العام
        </Button>
      ) : null}

      {error ? <p className="text-xs text-destructive">{error}</p> : null}

      <AssessmentAuditorPromptEditor
        open={promptOpen}
        onClose={() => setPromptOpen(false)}
      />
    </div>
  );
}

export async function fileToPdfDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () =>
      typeof reader.result === "string"
        ? resolve(reader.result)
        : reject(new Error("تعذّر قراءة الملف."));
    reader.onerror = () => reject(new Error("تعذّر قراءة الملف."));
    reader.readAsDataURL(file);
  });
}
