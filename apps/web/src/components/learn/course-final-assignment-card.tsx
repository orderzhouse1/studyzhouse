"use client";

import { useState } from "react";
import { Download, FileText, Loader2 } from "lucide-react";

import type { CourseFinalAssignment } from "@/lib/course-final-assignments";
import {
  adminFinalAssignmentDownloadPath,
  studentFinalAssignmentDownloadPath,
} from "@/lib/course-final-assignments";
import { Button } from "@/components/ui/button";

async function downloadProtectedPdf(
  apiPath: string,
  fileName: string,
): Promise<void> {
  const res = await fetch(`/api/v1${apiPath}`, {
    method: "GET",
    credentials: "include",
  });

  if (!res.ok) {
    let message = "تعذّر تحميل الملف.";
    try {
      const json = (await res.json()) as {
        error?: { message?: string };
      };
      if (json.error?.message) message = json.error.message;
    } catch {
      // ignore non-JSON error bodies
    }
    throw new Error(message);
  }

  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  try {
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName;
    a.rel = "noopener";
    document.body.appendChild(a);
    a.click();
    a.remove();
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function CourseFinalAssignmentCard({
  assignment,
  variant = "student",
  /** When the quiz final card is also shown, disambiguate the PDF title. */
  disambiguateFromQuiz = false,
}: {
  assignment: CourseFinalAssignment;
  variant?: "student" | "admin";
  disambiguateFromQuiz?: boolean;
}): React.ReactElement {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const title =
    variant === "student" && disambiguateFromQuiz
      ? "ملف تعليمات الاختبار النهائي"
      : "الاختبار النهائي";

  const studentNote = disambiguateFromQuiz
    ? "حمّل ملف التعليمات قبل بدء إعداد البحث النهائي."
    : "حمّل ملف التعليمات وابدأ إعداد البحث النهائي المطلوب.";

  async function onDownload(): Promise<void> {
    setBusy(true);
    setError(null);
    try {
      const apiPath =
        variant === "admin"
          ? adminFinalAssignmentDownloadPath(assignment.courseId)
          : studentFinalAssignmentDownloadPath(assignment.courseSlug);
      await downloadProtectedPdf(apiPath, assignment.fileName);
    } catch (e) {
      setError(e instanceof Error ? e.message : "تعذّر تحميل الملف.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="w-full rounded-2xl border border-primary/25 bg-primary/[0.04] p-4 shadow-sm ring-1 ring-primary/15">
      <div className="flex items-start gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
          <FileText className="h-5 w-5" aria-hidden />
        </div>
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-bold text-heading">{title}</h3>
          <p className="mt-1 text-xs font-medium text-heading/80">
            {assignment.displayNameAr}
          </p>
          {variant === "student" ? (
            <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
              {studentNote}
            </p>
          ) : (
            <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
              {assignment.descriptionAr}
            </p>
          )}
          <p className="mt-2 text-[0.6875rem] text-muted-foreground">
            ملف:{" "}
            <span className="font-mono text-heading/80">
              {assignment.fileName}
            </span>
          </p>
          <div className="mt-3">
            <Button
              type="button"
              size="sm"
              className="gap-1.5"
              disabled={busy}
              onClick={() => void onDownload()}
            >
              {busy ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
              ) : (
                <Download className="h-3.5 w-3.5" aria-hidden />
              )}
              {variant === "admin" ? "فتح / تحميل الملف" : "تحميل ملف الاختبار"}
            </Button>
          </div>
          {error ? (
            <p className="mt-2 text-[0.6875rem] text-destructive">{error}</p>
          ) : null}
          {variant === "student" ? (
            <p className="mt-2 text-[0.625rem] leading-relaxed text-muted-foreground">
              تحميل الملف لا يُكمل الكورس تلقائياً. سلّم البحث وفق تعليمات الملف.
            </p>
          ) : (
            <p className="mt-2 text-[0.625rem] leading-relaxed text-amber-800/90 dark:text-amber-200/80">
              ملف الاختبار النهائي مرتبط بهذه الدورة ويتم تحميله عبر رابط محمي
              للطلاب المسجلين.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
