"use client";

import {
  AssessmentAttemptPassedBadge,
  AssessmentAttemptStatusBadge,
} from "@/components/admin/assessments/assessment-attempt-status-badge";
import { Button } from "@/components/ui/button";
import type { AdminAssessmentAttemptSummary } from "@/lib/admin-assessment-api";
import { formatAdminDateTime } from "@/lib/admin-assessment-ui";

export function AssessmentAttemptsTable({
  items,
  busy,
  onViewDetail,
  onOverride,
}: {
  items: AdminAssessmentAttemptSummary[];
  busy?: boolean;
  onViewDetail: (attemptId: string) => void;
  onOverride: (attempt: AdminAssessmentAttemptSummary) => void;
}): React.ReactElement {
  if (items.length === 0) {
    return (
      <p className="rounded-xl border border-dashed border-border/80 px-3 py-6 text-center text-xs text-muted-foreground">
        لا توجد محاولات مطابقة للفلاتر الحالية.
      </p>
    );
  }

  return (
    <div className="overflow-x-auto rounded-xl border border-border/70">
      <table className="min-w-full text-start text-xs">
        <thead className="bg-muted/40 text-muted-foreground">
          <tr>
            <th className="px-3 py-2 font-semibold">الطالب</th>
            <th className="px-3 py-2 font-semibold">البريد</th>
            <th className="px-3 py-2 font-semibold">رقم المحاولة</th>
            <th className="px-3 py-2 font-semibold">الحالة</th>
            <th className="px-3 py-2 font-semibold">الدرجة</th>
            <th className="px-3 py-2 font-semibold">النتيجة</th>
            <th className="px-3 py-2 font-semibold">بدأ في</th>
            <th className="px-3 py-2 font-semibold">سلّم في</th>
            <th className="px-3 py-2 font-semibold">ينتهي في</th>
            <th className="px-3 py-2 font-semibold">إجراءات</th>
          </tr>
        </thead>
        <tbody>
          {items.map((row) => (
            <tr key={row.id} className="border-t border-border/60 bg-card">
              <td className="px-3 py-2 font-medium text-heading">
                {row.student?.fullName ?? "—"}
              </td>
              <td className="px-3 py-2 text-muted-foreground">
                {row.student?.email ?? "—"}
              </td>
              <td className="px-3 py-2 tabular-nums">{row.attemptNumber}</td>
              <td className="px-3 py-2">
                <AssessmentAttemptStatusBadge status={row.status} />
              </td>
              <td className="px-3 py-2 tabular-nums">
                {row.score != null ? `${row.score}%` : "—"}
              </td>
              <td className="px-3 py-2">
                <AssessmentAttemptPassedBadge passed={row.passed} />
              </td>
              <td className="px-3 py-2 whitespace-nowrap text-muted-foreground">
                {formatAdminDateTime(row.startedAt)}
              </td>
              <td className="px-3 py-2 whitespace-nowrap text-muted-foreground">
                {formatAdminDateTime(row.submittedAt)}
              </td>
              <td className="px-3 py-2 whitespace-nowrap text-muted-foreground">
                {formatAdminDateTime(row.expiresAt)}
              </td>
              <td className="px-3 py-2">
                <div className="flex flex-wrap gap-1.5">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 rounded-lg text-[0.6875rem]"
                    disabled={busy}
                    onClick={() => onViewDetail(row.id)}
                  >
                    عرض التفاصيل
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="h-7 rounded-lg text-[0.6875rem]"
                    disabled={busy}
                    onClick={() => onOverride(row)}
                  >
                    إجراءات الأدمن
                  </Button>
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
