"use client";

import { Award, Loader2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

import { CertificateSchemaNotReadyBanner } from "@/components/certificates/certificate-schema-not-ready-banner";
import { StudentCertificateCard } from "@/components/student/student-certificate-card";
import { StudentAccountPageHeader } from "@/components/student/student-account-page-header";
import { STUDENT_CONTENT_PAD } from "@/components/student/student-dashboard-ui";
import { Button } from "@/components/ui/button";
import {
  CERTIFICATE_SCHEMA_NOT_READY_STUDENT_MESSAGE,
  isCertificateSchemaNotReadyError,
  listStudentCertificates,
  studentMessageForCertificateError,
  type StudentCertificateItem,
} from "@/lib/student-certificate-api";
import { cn } from "@/lib/utils";

export function StudentCertificatesPanel(): React.ReactElement {
  const [items, setItems] = useState<StudentCertificateItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [schemaNotReady, setSchemaNotReady] = useState(false);

  const load = useCallback(async (): Promise<void> => {
    setLoading(true);
    setError(null);
    setSchemaNotReady(false);
    try {
      setItems(await listStudentCertificates());
    } catch (e) {
      setItems([]);
      if (isCertificateSchemaNotReadyError(e)) {
        setSchemaNotReady(true);
        return;
      }
      setError(studentMessageForCertificateError(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <>
      <StudentAccountPageHeader
        eyebrow="حسابي"
        title="شهاداتي"
        description="شهادات إتمام الكورسات الصادرة لحسابك."
      />
      <div className={cn("pb-16", STUDENT_CONTENT_PAD)}>
        <div className="mx-auto w-full max-w-3xl space-y-4 py-6 md:py-8">
          {schemaNotReady ? (
            <CertificateSchemaNotReadyBanner
              message={CERTIFICATE_SCHEMA_NOT_READY_STUDENT_MESSAGE}
            />
          ) : null}

          {loading ? (
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
              جارٍ تحميل الشهادات…
            </p>
          ) : null}

          {error ? (
            <div className="rounded-xl border border-destructive/25 bg-destructive/5 p-4 text-sm text-destructive">
              <p>{error}</p>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="mt-3 rounded-xl"
                onClick={() => void load()}
              >
                إعادة المحاولة
              </Button>
            </div>
          ) : null}

          {!loading && !schemaNotReady && !error && items.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-border/80 bg-card px-4 py-10 text-center">
              <Award className="mx-auto h-8 w-8 text-muted-foreground/40" />
              <p className="mt-3 text-sm font-medium text-heading">
                لا توجد شهادات صادرة بعد.
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                ستظهر هنا بعد إكمال متطلبات الكورسات المؤهلة.
              </p>
            </div>
          ) : null}

          <div className="space-y-3">
            {items.map((c) => (
              <StudentCertificateCard key={c.id} certificate={c} />
            ))}
          </div>
        </div>
      </div>
    </>
  );
}
