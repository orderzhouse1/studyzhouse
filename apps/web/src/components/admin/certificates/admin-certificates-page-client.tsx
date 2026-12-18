"use client";

import { Loader2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";

import { AdminCertificateDetailDrawer } from "@/components/admin/certificates/admin-certificate-detail-drawer";
import {
  AdminCertificatesFilters,
  EMPTY_CERTIFICATES_FILTERS,
  type CertificatesFilterState,
} from "@/components/admin/certificates/admin-certificates-filters";
import { AdminCertificatesTable } from "@/components/admin/certificates/admin-certificates-table";
import { CertificateRevokeModal } from "@/components/admin/certificates/certificate-revoke-modal";
import { CertificateSchemaNotReadyBanner } from "@/components/certificates/certificate-schema-not-ready-banner";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import {
  CERTIFICATE_SCHEMA_NOT_READY_ADMIN_MESSAGE,
  adminMessageForCertificateError,
  isCertificateSchemaNotReadyError,
  listAdminCertificates,
  type AdminCertificateItem,
} from "@/lib/admin-certificate-api";

const PAGE_SIZE = 20;

export function AdminCertificatesPageClient(): React.ReactElement {
  const [filters, setFilters] = useState<CertificatesFilterState>(
    EMPTY_CERTIFICATES_FILTERS,
  );
  const [applied, setApplied] = useState<CertificatesFilterState>(
    EMPTY_CERTIFICATES_FILTERS,
  );
  const [page, setPage] = useState(1);
  const [items, setItems] = useState<AdminCertificateItem[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [schemaNotReady, setSchemaNotReady] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [revokeTarget, setRevokeTarget] =
    useState<AdminCertificateItem | null>(null);

  const load = useCallback(async (): Promise<void> => {
    setLoading(true);
    setError(null);
    setSchemaNotReady(false);
    try {
      const data = await listAdminCertificates({
        studentId: applied.studentId || undefined,
        courseId: applied.courseId || undefined,
        status: applied.status || undefined,
        dateFrom: applied.dateFrom
          ? new Date(applied.dateFrom).toISOString()
          : undefined,
        dateTo: applied.dateTo
          ? new Date(`${applied.dateTo}T23:59:59.999`).toISOString()
          : undefined,
        page,
        limit: PAGE_SIZE,
      });
      setItems(data.items);
      setTotal(data.total);
    } catch (e) {
      setItems([]);
      setTotal(0);
      if (isCertificateSchemaNotReadyError(e)) {
        setSchemaNotReady(true);
        return;
      }
      setError(adminMessageForCertificateError(e));
    } finally {
      setLoading(false);
    }
  }, [applied, page]);

  useEffect(() => {
    void load();
  }, [load]);

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  const pageStats = useMemo(() => {
    const active = items.filter((i) => i.status === "ACTIVE").length;
    const revoked = items.filter((i) => i.status === "REVOKED").length;
    return { active, revoked, shown: items.length };
  }, [items]);

  function applyFilters(): void {
    setPage(1);
    setApplied(filters);
  }

  function resetFilters(): void {
    setFilters(EMPTY_CERTIFICATES_FILTERS);
    setApplied(EMPTY_CERTIFICATES_FILTERS);
    setPage(1);
  }

  function patchItem(updated: AdminCertificateItem): void {
    setItems((prev) =>
      prev.map((row) => (row.id === updated.id ? updated : row)),
    );
  }

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="الإدارة"
        title="إدارة الشهادات"
        description="عرض الشهادات الصادرة، التحقق من التفاصيل، وإلغاء الشهادات عند الحاجة."
      />

      {schemaNotReady ? (
        <CertificateSchemaNotReadyBanner
          message={CERTIFICATE_SCHEMA_NOT_READY_ADMIN_MESSAGE}
        />
      ) : (
        <>
          <div className="grid gap-2 sm:grid-cols-3">
            <div className="rounded-xl border border-border/70 bg-card px-3 py-2.5 text-xs">
              <p className="text-muted-foreground">إجمالي النتائج</p>
              <p className="mt-0.5 text-lg font-bold tabular-nums text-heading">
                {total}
              </p>
            </div>
            <div className="rounded-xl border border-border/70 bg-card px-3 py-2.5 text-xs">
              <p className="text-muted-foreground">فعّالة (هذه الصفحة)</p>
              <p className="mt-0.5 text-lg font-bold tabular-nums text-heading">
                {pageStats.active}
              </p>
            </div>
            <div className="rounded-xl border border-border/70 bg-card px-3 py-2.5 text-xs">
              <p className="text-muted-foreground">ملغاة (هذه الصفحة)</p>
              <p className="mt-0.5 text-lg font-bold tabular-nums text-heading">
                {pageStats.revoked}
              </p>
            </div>
          </div>

          <AdminCertificatesFilters
            value={filters}
            onChange={setFilters}
            onApply={applyFilters}
            onReset={resetFilters}
            disabled={loading}
          />

          {notice ? (
            <p className="rounded-lg border border-emerald-200 bg-emerald-50/80 px-2.5 py-1.5 text-xs text-emerald-900">
              {notice}
            </p>
          ) : null}
          {error ? <p className="text-xs text-destructive">{error}</p> : null}

          {loading ? (
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
              جارٍ تحميل الشهادات…
            </p>
          ) : (
            <AdminCertificatesTable
              items={items}
              onView={(id) => setDetailId(id)}
              onRevoke={(item) => setRevokeTarget(item)}
            />
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
            <span>
              صفحة {page} من {totalPages}
            </span>
            <div className="flex gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-8 rounded-lg"
                disabled={loading || page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                السابق
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-8 rounded-lg"
                disabled={loading || page >= totalPages}
                onClick={() => setPage((p) => p + 1)}
              >
                التالي
              </Button>
            </div>
          </div>
        </>
      )}

      <AdminCertificateDetailDrawer
        open={Boolean(detailId)}
        certificateId={detailId}
        onClose={() => setDetailId(null)}
        onRevoke={(item) => setRevokeTarget(item)}
        onSchemaNotReady={() => setSchemaNotReady(true)}
        onUpdated={patchItem}
      />

      <CertificateRevokeModal
        open={Boolean(revokeTarget)}
        certificate={revokeTarget}
        onClose={() => setRevokeTarget(null)}
        onSuccess={(updated) => {
          patchItem(updated);
          setRevokeTarget(null);
          setNotice("تم إلغاء الشهادة بنجاح.");
          void load();
        }}
      />
    </div>
  );
}
