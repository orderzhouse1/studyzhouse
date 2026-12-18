"use client";

import { Download } from "lucide-react";
import { useState } from "react";

import { CertificateStatusBadge } from "@/components/certificates/certificate-status-badge";
import { Button } from "@/components/ui/button";
import type { AdminCertificateItem } from "@/lib/admin-certificate-api";
import {
  adminCertificatePdfDownloadPath,
  certificatePdfFileName,
  downloadCertificatePdfBlob,
  formatCertificateDate,
} from "@/lib/certificate-ui";

export function AdminCertificatesTable({
  items,
  onView,
  onRevoke,
}: {
  items: AdminCertificateItem[];
  onView: (id: string) => void;
  onRevoke: (item: AdminCertificateItem) => void;
}): React.ReactElement {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function onDownload(row: AdminCertificateItem): Promise<void> {
    setBusyId(row.id);
    setError(null);
    try {
      await downloadCertificatePdfBlob(
        adminCertificatePdfDownloadPath(row.id),
        certificatePdfFileName(row.certificateNumber),
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "تعذّر تحميل ملف الشهادة.");
    } finally {
      setBusyId(null);
    }
  }

  if (items.length === 0) {
    return (
      <p className="rounded-xl border border-dashed border-border/80 px-3 py-8 text-center text-sm text-muted-foreground">
        لا توجد شهادات مطابقة للفلاتر الحالية.
      </p>
    );
  }

  return (
    <div className="space-y-2">
      {error ? <p className="text-xs text-destructive">{error}</p> : null}
      <div className="overflow-x-auto rounded-xl border border-border/70">
        <table className="w-full min-w-[52rem] text-start text-xs">
          <thead className="bg-muted/40 text-muted-foreground">
            <tr>
              <th className="px-3 py-2 font-semibold">الطالب</th>
              <th className="px-3 py-2 font-semibold">الكورس</th>
              <th className="px-3 py-2 font-semibold">رقم الشهادة</th>
              <th className="px-3 py-2 font-semibold">رمز التحقق</th>
              <th className="px-3 py-2 font-semibold">الحالة</th>
              <th className="px-3 py-2 font-semibold">تاريخ الإصدار</th>
              <th className="px-3 py-2 font-semibold">تاريخ الإلغاء</th>
              <th className="px-3 py-2 font-semibold">إجراءات</th>
            </tr>
          </thead>
          <tbody>
            {items.map((row) => (
              <tr key={row.id} className="border-t border-border/60">
                <td className="px-3 py-2.5">
                  <div className="font-medium text-heading">
                    {row.studentName}
                  </div>
                  {row.studentEmail ? (
                    <div className="text-[0.625rem] text-muted-foreground">
                      {row.studentEmail}
                    </div>
                  ) : null}
                </td>
                <td className="px-3 py-2.5 text-heading">{row.courseTitle}</td>
                <td className="px-3 py-2.5 font-mono text-[0.6875rem]">
                  {row.certificateNumber}
                </td>
                <td
                  className="px-3 py-2.5 font-mono text-[0.6875rem]"
                  dir="ltr"
                >
                  {row.verificationCode}
                </td>
                <td className="px-3 py-2.5">
                  <CertificateStatusBadge status={row.status} />
                </td>
                <td className="px-3 py-2.5">
                  {formatCertificateDate(row.issuedAt)}
                </td>
                <td className="px-3 py-2.5">
                  {formatCertificateDate(row.revokedAt)}
                </td>
                <td className="px-3 py-2.5">
                  <div className="flex flex-wrap gap-1.5">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-7 rounded-lg px-2 text-[0.6875rem]"
                      onClick={() => onView(row.id)}
                    >
                      عرض التفاصيل
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-7 rounded-lg px-2 text-[0.6875rem]"
                      disabled={busyId === row.id}
                      onClick={() => void onDownload(row)}
                    >
                      <Download className="h-3 w-3" aria-hidden />
                      تحميل PDF
                    </Button>
                    {row.status === "ACTIVE" ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-7 rounded-lg px-2 text-[0.6875rem] text-destructive"
                        onClick={() => onRevoke(row)}
                      >
                        إلغاء الشهادة
                      </Button>
                    ) : null}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
