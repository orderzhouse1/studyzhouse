"use client";

import { Loader2, Search } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";

import { SuperAdminAssessmentSubmissionDetailDrawer } from "@/components/super-admin/super-admin-assessment-submission-detail-drawer";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  listSuperAdminSubmissionStudents,
  messageForSuperAdminSubmissionError,
  type SuperAdminSubmissionStudentRow,
} from "@/lib/super-admin-assessment-submission-api";

function formatDate(iso: string | null): string {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleString("ar");
  } catch {
    return iso;
  }
}

export function SuperAdminAssessmentSubmissionsPanel(): React.ReactElement {
  const [rows, setRows] = useState<SuperAdminSubmissionStudentRow[]>([]);
  const [meta, setMeta] = useState<{
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [detailUserId, setDetailUserId] = useState<string | null>(null);

  const qsKey = useMemo(
    () => `${page}|${search}|${status}`,
    [page, search, status],
  );

  const load = useCallback(async (): Promise<void> => {
    setLoading(true);
    setError(null);
    try {
      const data = await listSuperAdminSubmissionStudents({
        page,
        pageSize: 20,
        search: search || undefined,
        reviewStatus: status || undefined,
      });
      setRows(data.items);
      setMeta(data.meta);
    } catch (e) {
      setRows([]);
      setMeta(null);
      setError(messageForSuperAdminSubmissionError(e));
    } finally {
      setLoading(false);
    }
  }, [page, search, status]);

  useEffect(() => {
    void load();
  }, [load, qsKey]);

  return (
    <div className="space-y-5" dir="rtl">
      <PageHeader
        title="نتائج الاختبارات"
        description="عرض الطلاب الذين سلّموا اختباراتهم ومراجعة التسليمات حسب الكورس."
      />

      <Card className="rounded-2xl border-border/70 shadow-sm">
        <CardContent className="space-y-4 p-4 sm:p-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <div className="min-w-0 flex-1 space-y-1.5">
              <label className="text-xs font-medium text-muted-foreground">
                بحث
              </label>
              <div className="relative">
                <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder="اسم الطالب أو البريد…"
                  className="rounded-xl ps-9"
                />
              </div>
            </div>
            <div className="space-y-1.5 sm:w-48">
              <label className="text-xs font-medium text-muted-foreground">
                حالة المراجعة
              </label>
              <select
                className="h-10 w-full rounded-xl border border-input bg-background px-3 text-sm"
                value={status}
                onChange={(e) => {
                  setPage(1);
                  setStatus(e.target.value);
                }}
              >
                <option value="">الكل</option>
                <option value="SUBMITTED">مُسلَّم</option>
                <option value="UNDER_REVIEW">قيد المراجعة</option>
                <option value="REVIEWED">مراجع</option>
                <option value="PASSED">ناجح</option>
                <option value="FAILED">راسب</option>
              </select>
            </div>
            <Button
              type="button"
              className="rounded-xl"
              onClick={() => {
                setPage(1);
                setSearch(searchInput.trim());
              }}
            >
              تطبيق
            </Button>
          </div>

          {error ? (
            <p className="text-sm text-destructive">{error}</p>
          ) : null}

          {loading ? (
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
              جارٍ التحميل…
            </p>
          ) : null}

          {!loading && rows.length === 0 ? (
            <p className="rounded-xl border border-dashed border-border/80 px-3 py-8 text-center text-sm text-muted-foreground">
              لا يوجد طلاب لديهم تسليمات اختبارات حالياً.
            </p>
          ) : null}

          {rows.length > 0 ? (
            <div className="overflow-x-auto rounded-xl border border-border/70">
              <table className="w-full min-w-[720px] text-sm">
                <thead className="bg-muted/40 text-xs text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2.5 text-start font-semibold">
                      الطالب
                    </th>
                    <th className="px-3 py-2.5 text-start font-semibold">
                      البريد الإلكتروني
                    </th>
                    <th className="px-3 py-2.5 text-start font-semibold">
                      عدد التسليمات
                    </th>
                    <th className="px-3 py-2.5 text-start font-semibold">
                      عدد الكورسات
                    </th>
                    <th className="px-3 py-2.5 text-start font-semibold">
                      آخر تسليم
                    </th>
                    <th className="px-3 py-2.5 text-start font-semibold">
                      قيد المراجعة
                    </th>
                    <th className="px-3 py-2.5 text-start font-semibold">
                      مكتمل/مراجع
                    </th>
                    <th className="px-3 py-2.5 text-start font-semibold">
                      إجراء
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr
                      key={row.userId}
                      className="border-t border-border/60 hover:bg-muted/20"
                    >
                      <td className="px-3 py-2.5 font-medium text-heading">
                        {row.fullName}
                      </td>
                      <td className="px-3 py-2.5 text-muted-foreground" dir="ltr">
                        {row.email}
                      </td>
                      <td className="px-3 py-2.5">{row.submissionCount}</td>
                      <td className="px-3 py-2.5">{row.courseCount}</td>
                      <td className="px-3 py-2.5 text-xs">
                        {formatDate(row.lastSubmittedAt)}
                      </td>
                      <td className="px-3 py-2.5">{row.pendingReviewCount}</td>
                      <td className="px-3 py-2.5">{row.reviewedCount}</td>
                      <td className="px-3 py-2.5">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="rounded-xl"
                          onClick={() => setDetailUserId(row.userId)}
                        >
                          عرض التسليمات
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}

          {meta && meta.totalPages > 1 ? (
            <div className="flex items-center justify-between gap-3 text-xs text-muted-foreground">
              <span>
                صفحة {meta.page} من {meta.totalPages} ({meta.total} طالب)
              </span>
              <div className="flex gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="rounded-xl"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  السابق
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="rounded-xl"
                  disabled={page >= meta.totalPages}
                  onClick={() => setPage((p) => p + 1)}
                >
                  التالي
                </Button>
              </div>
            </div>
          ) : null}
        </CardContent>
      </Card>

      <SuperAdminAssessmentSubmissionDetailDrawer
        open={Boolean(detailUserId)}
        userId={detailUserId}
        onClose={() => setDetailUserId(null)}
        onChanged={() => void load()}
      />
    </div>
  );
}
