"use client";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { AdminAssessmentAttemptsQueryInput } from "@/lib/admin-assessment-api";

export type AttemptsFilterState = {
  studentId: string;
  status: AdminAssessmentAttemptsQueryInput["status"] | "";
  passed: "" | "true" | "false";
  dateFrom: string;
  dateTo: string;
};

export const EMPTY_ATTEMPTS_FILTERS: AttemptsFilterState = {
  studentId: "",
  status: "",
  passed: "",
  dateFrom: "",
  dateTo: "",
};

export function AssessmentAttemptsFilters({
  value,
  onChange,
  onApply,
  onReset,
  disabled,
}: {
  value: AttemptsFilterState;
  onChange: (next: AttemptsFilterState) => void;
  onApply: () => void;
  onReset: () => void;
  disabled?: boolean;
}): React.ReactElement {
  return (
    <div className="space-y-3 rounded-xl border border-border/70 bg-muted/20 p-3">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <div className="space-y-1">
          <Label htmlFor="attempt-student-id" className="text-[0.6875rem]">
            معرّف الطالب
          </Label>
          <Input
            id="attempt-student-id"
            value={value.studentId}
            disabled={disabled}
            placeholder="cuid اختياري"
            className="h-9 rounded-lg text-xs"
            onChange={(e) =>
              onChange({ ...value, studentId: e.target.value })
            }
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor="attempt-status" className="text-[0.6875rem]">
            الحالة
          </Label>
          <select
            id="attempt-status"
            className="flex h-9 w-full rounded-lg border border-input bg-background px-2 text-xs"
            value={value.status ?? ""}
            disabled={disabled}
            onChange={(e) =>
              onChange({
                ...value,
                status: e.target.value as AttemptsFilterState["status"],
              })
            }
          >
            <option value="">الكل</option>
            <option value="IN_PROGRESS">قيد التنفيذ</option>
            <option value="SUBMITTED">تم التسليم</option>
            <option value="PASSED">ناجح</option>
            <option value="FAILED">راسب</option>
            <option value="EXPIRED">منتهية</option>
            <option value="CANCELLED">ملغاة</option>
          </select>
        </div>
        <div className="space-y-1">
          <Label htmlFor="attempt-passed" className="text-[0.6875rem]">
            النتيجة
          </Label>
          <select
            id="attempt-passed"
            className="flex h-9 w-full rounded-lg border border-input bg-background px-2 text-xs"
            value={value.passed}
            disabled={disabled}
            onChange={(e) =>
              onChange({
                ...value,
                passed: e.target.value as AttemptsFilterState["passed"],
              })
            }
          >
            <option value="">الكل</option>
            <option value="true">ناجح</option>
            <option value="false">راسب</option>
          </select>
        </div>
        <div className="space-y-1">
          <Label htmlFor="attempt-from" className="text-[0.6875rem]">
            من تاريخ
          </Label>
          <Input
            id="attempt-from"
            type="date"
            value={value.dateFrom}
            disabled={disabled}
            className="h-9 rounded-lg text-xs"
            onChange={(e) =>
              onChange({ ...value, dateFrom: e.target.value })
            }
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor="attempt-to" className="text-[0.6875rem]">
            إلى تاريخ
          </Label>
          <Input
            id="attempt-to"
            type="date"
            value={value.dateTo}
            disabled={disabled}
            className="h-9 rounded-lg text-xs"
            onChange={(e) => onChange({ ...value, dateTo: e.target.value })}
          />
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          className="h-8 rounded-lg text-xs"
          disabled={disabled}
          onClick={onApply}
        >
          تطبيق
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="h-8 rounded-lg text-xs"
          disabled={disabled}
          onClick={onReset}
        >
          إعادة ضبط
        </Button>
      </div>
    </div>
  );
}
