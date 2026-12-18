"use client";

import { FileText, Upload } from "lucide-react";
import { useState } from "react";

import { AssessmentSubmissionModal } from "@/components/learn/assessment-submission-modal";
import { Button } from "@/components/ui/button";
import type {
  StudentAssessmentProgressItem,
  StudentAssessmentSubmissionUiStatus,
} from "@/lib/student-assessment-api";
import {
  pdfAssignmentFileActions,
  STUDENT_ASSIGNMENT_FILE_MISSING_MESSAGE,
  STUDENT_ASSIGNMENT_FILES_PENDING_MESSAGE,
} from "@/lib/student-assessment-ui";

/**
 * Compact final-assessment entry for the lessons sidebar (same theme, no redesign).
 */
export function CourseFinalAssessmentSidebarEntry({
  item,
}: {
  item: StudentAssessmentProgressItem;
}): React.ReactElement {
  const [open, setOpen] = useState(false);
  const [submissionStatus, setSubmissionStatus] =
    useState<StudentAssessmentSubmissionUiStatus>(
      (item.submissionStatus as StudentAssessmentSubmissionUiStatus) ??
        "not_submitted",
    );
  const hasSubmission = submissionStatus !== "not_submitted";
  const fileActions = pdfAssignmentFileActions({
    hasAssignmentPdf: item.hasAssignmentPdf,
    downloadFailedAsMissing: false,
    hasSubmission,
    assignmentFiles: item.assignmentFiles,
  });

  return (
    <section className="mx-1.5 mb-2 rounded-xl border border-primary/25 bg-primary/[0.04] p-3 shadow-sm ring-1 ring-primary/15">
      <div className="flex items-start gap-2">
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
          <FileText className="h-4 w-4" aria-hidden />
        </div>
        <div className="min-w-0 flex-1">
          <h3 className="text-xs font-bold text-heading">الاختبار النهائي</h3>
          <p className="mt-1 text-[0.6875rem] leading-relaxed text-muted-foreground">
            {fileActions.submitDisabledForMissingFile
              ? `${STUDENT_ASSIGNMENT_FILE_MISSING_MESSAGE} ${STUDENT_ASSIGNMENT_FILES_PENDING_MESSAGE}`
              : "أكملت الدروس المطلوبة، يمكنك الآن تنفيذ الاختبار النهائي."}
          </p>
          <Button
            type="button"
            size="sm"
            variant={hasSubmission ? "outline" : "default"}
            className="mt-2 h-8 rounded-lg text-xs"
            disabled={fileActions.submitDisabledForMissingFile}
            onClick={() => setOpen(true)}
          >
            <Upload className="h-3.5 w-3.5" />
            {hasSubmission ? "عرض التسليم" : "تسليم الاختبار"}
          </Button>
        </div>
      </div>

      <AssessmentSubmissionModal
        open={open}
        assessmentId={item.assessmentId}
        assessmentTitle={item.title || "الاختبار النهائي"}
        onClose={() => setOpen(false)}
        onSaved={(submission) => {
          setSubmissionStatus(submission.uiStatus);
        }}
      />
    </section>
  );
}
