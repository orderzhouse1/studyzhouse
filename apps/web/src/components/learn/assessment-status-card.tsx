"use client";

import { ClipboardCheck, Loader2, Lock } from "lucide-react";

import { Button } from "@/components/ui/button";
import type { StudentAssessmentProgressItem } from "@/lib/student-assessment-api";
import {
  type AssessmentCardKind,
  type AssessmentPrimaryAction,
  assessmentPrimaryActionLabelAr,
  assessmentStatusMessageAr,
  resolveAssessmentPrimaryAction,
} from "@/lib/student-assessment-ui";
import { cn } from "@/lib/utils";

export function AssessmentStatusCard({
  kind,
  title,
  item,
  passingScore,
  blockers,
  note,
  busy,
  actionError,
  onStart,
  onContinue,
  onViewResult,
  className,
}: {
  kind: AssessmentCardKind;
  title: string;
  item: StudentAssessmentProgressItem;
  passingScore?: number | null;
  blockers?: string[];
  note?: string | null;
  busy?: boolean;
  actionError?: string | null;
  onStart?: () => void;
  onContinue?: () => void;
  onViewResult?: () => void;
  className?: string;
}): React.ReactElement {
  const action = resolveAssessmentPrimaryAction(item);
  const statusText = assessmentStatusMessageAr(kind, item.uiStatus);
  const actionLabel = assessmentPrimaryActionLabelAr(kind, action);
  const locked =
    item.isLocked ||
    item.uiStatus === "locked" ||
    action === "disabled";

  function handlePrimary(): void {
    if (busy) return;
    if (action === "start") onStart?.();
    else if (action === "continue") onContinue?.();
    else if (action === "view_result") onViewResult?.();
  }

  const primaryDisabled =
    busy ||
    action === "disabled" ||
    (action === "start" && !onStart) ||
    (action === "continue" && !onContinue) ||
    (action === "view_result" && !onViewResult);

  return (
    <div
      className={cn(
        "w-full rounded-2xl border border-border/80 bg-card p-4 shadow-sm ring-1 ring-border/50",
        kind === "course_final" &&
          "border-primary/25 bg-primary/[0.03] ring-primary/15",
        className,
      )}
    >
      <div className="flex items-start gap-3">
        <div
          className={cn(
            "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl",
            kind === "course_final"
              ? "bg-primary/10 text-primary"
              : "bg-secondary text-secondary-foreground",
          )}
        >
          {locked ? (
            <Lock className="h-5 w-5" aria-hidden />
          ) : (
            <ClipboardCheck className="h-5 w-5" aria-hidden />
          )}
        </div>
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-bold text-heading">{title}</h3>
          {item.title && item.title !== title ? (
            <p className="mt-0.5 text-[0.6875rem] text-muted-foreground">
              {item.title}
            </p>
          ) : null}
          <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
            {statusText}
          </p>
          {item.lockReason ? (
            <p className="mt-1 text-[0.6875rem] text-amber-800/90">
              {item.lockReason}
            </p>
          ) : null}
          {note ? (
            <p className="mt-1.5 text-[0.6875rem] leading-relaxed text-muted-foreground">
              {note}
            </p>
          ) : null}

          <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1.5 text-[0.6875rem] sm:grid-cols-3">
            <div>
              <dt className="text-muted-foreground">المحاولات</dt>
              <dd className="font-semibold tabular-nums text-heading">
                {item.attemptsUsed} مستخدمة
                {item.attemptsRemaining >= 0
                  ? ` · ${item.attemptsRemaining} متبقية`
                  : ""}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">أفضل نتيجة</dt>
              <dd className="font-semibold tabular-nums text-heading">
                {item.bestScore != null ? `${item.bestScore}%` : "—"}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">الحالة</dt>
              <dd className="font-semibold text-heading">
                {formatLatestStatusAr(item)}
              </dd>
            </div>
            {passingScore != null ? (
              <div>
                <dt className="text-muted-foreground">درجة النجاح</dt>
                <dd className="font-semibold tabular-nums text-heading">
                  {passingScore}%
                </dd>
              </div>
            ) : null}
          </dl>

          {blockers && blockers.length > 0 ? (
            <ul className="mt-2 list-disc space-y-0.5 pe-4 text-[0.6875rem] text-muted-foreground">
              {blockers.map((b) => (
                <li key={b}>{b}</li>
              ))}
            </ul>
          ) : null}

          <div className="mt-3">
            <Button
              type="button"
              size="sm"
              className="gap-1.5"
              disabled={primaryDisabled}
              onClick={handlePrimary}
              title={
                action === "disabled"
                  ? item.lockReason ?? statusText
                  : undefined
              }
            >
              {busy ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
              ) : null}
              {actionLabel}
            </Button>
          </div>
          {actionError ? (
            <p className="mt-2 text-[0.6875rem] text-destructive">
              {actionError}
            </p>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function formatLatestStatusAr(item: StudentAssessmentProgressItem): string {
  if (item.passed) return "ناجح";
  if (item.latestAttemptStatus === "FAILED") return "راسب";
  if (item.latestAttemptStatus === "IN_PROGRESS") return "جارية";
  if (item.latestAttemptStatus === "PASSED") return "ناجح";
  if (item.latestAttemptStatus === "SUBMITTED") return "مُرسلة";
  if (item.uiStatus === "available") return "جاهز";
  if (item.uiStatus === "locked") return "مقفل";
  return "—";
}

export type { AssessmentPrimaryAction };
