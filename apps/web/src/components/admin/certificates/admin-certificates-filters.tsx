"use client";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { AdminCertificatesQueryInput } from "@/lib/admin-certificate-api";

export type CertificatesFilterState = {
  studentId: string;
  courseId: string;
  status: NonNullable<AdminCertificatesQueryInput["status"]> | "";
  dateFrom: string;
  dateTo: string;
};

export const EMPTY_CERTIFICATES_FILTERS: CertificatesFilterState = {
  studentId: "",
  courseId: "",
  status: "",
  dateFrom: "",
  dateTo: "",
};

export function AdminCertificatesFilters({
  value,
  onChange,
  onApply,
  onReset,
  disabled,
}: {
  value: CertificatesFilterState;
  onChange: (next: CertificatesFilterState) => void;
  onApply: () => void;
  onReset: () => void;
  disabled?: boolean;
}): React.ReactElement {
  return (
    <div className="space-y-3 rounded-xl border border-border/70 bg-muted/20 p-3">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <div className="space-y-1">
          <Label htmlFor="cert-student-id" className="text-[0.6875rem]">
            معرّف الطالب
          </Label>
          <Input
            id="cert-student-id"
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
          <Label htmlFor="cert-course-id" className="text-[0.6875rem]">
            معرّف الكورس
          </Label>
          <Input
            id="cert-course-id"
            value={value.courseId}
            disabled={disabled}
            placeholder="cuid اختياري"
            className="h-9 rounded-lg text-xs"
            onChange={(e) => onChange({ ...value, courseId: e.target.value })}
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor="cert-status" className="text-[0.6875rem]">
            الحالة
          </Label>
          <select
            id="cert-status"
            className="flex h-9 w-full rounded-lg border border-input bg-background px-2 text-xs"
            value={value.status}
            disabled={disabled}
            onChange={(e) =>
              onChange({
                ...value,
                status: e.target.value as CertificatesFilterState["status"],
              })
            }
          >
            <option value="">الكل</option>
            <option value="ACTIVE">فعّالة</option>
            <option value="REVOKED">ملغاة</option>
          </select>
        </div>
        <div className="space-y-1">
          <Label htmlFor="cert-from" className="text-[0.6875rem]">
            من تاريخ
          </Label>
          <Input
            id="cert-from"
            type="date"
            value={value.dateFrom}
            disabled={disabled}
            className="h-9 rounded-lg text-xs"
            onChange={(e) => onChange({ ...value, dateFrom: e.target.value })}
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor="cert-to" className="text-[0.6875rem]">
            إلى تاريخ
          </Label>
          <Input
            id="cert-to"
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
