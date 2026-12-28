"use client";

import { ArrowLeft, CheckCircle2, Link2, Loader2 } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";

import { STUDENT_CONTENT_PAD } from "@/components/student/student-dashboard-ui";
import { Button } from "@/components/ui/button";
import { clearGrantToken, readGrantToken } from "@/lib/orderzhouse-grant";
import { StudentApiError, invalidateStudentDataCache, studentFetchJson } from "@/lib/student-client-api";
import { cn } from "@/lib/utils";

type Preview = {
  course: { title: string; slug: string };
  orderzhouseAccount: string | null;
  studyzhouseAccount: { fullName: string; email: string };
  alreadyLinked: boolean;
  consumed: boolean;
  expiresAt: string;
};

const post = <T,>(path: string, body: unknown) =>
  studentFetchJson<{ data: T }>(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.data);

const messageOf = (e: unknown) => (e instanceof StudentApiError ? e.message : "تعذّر إكمال الطلب. حاول مرة أخرى.");

export function OrderzhouseConfirmPanel(): React.ReactElement {
  const [token, setToken] = useState<string | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const t = readGrantToken();
    if (!t) {
      setError("لا يوجد طلب ربط مفتوح. افتح رابط التأهيل من حسابك في OrderzHouse.");
      return;
    }
    setToken(t);
    post<Preview>("/student/orderzhouse/grants/preview", { token: t })
      .then((p) => {
        setPreview(p);
        if (p.consumed) {
          setDone(true);
          clearGrantToken();
        }
      })
      .catch((e) => setError(messageOf(e)));
  }, []);

  async function confirm() {
    if (!token || !agreed) return;
    setBusy(true);
    setError(null);
    try {
      await post("/student/orderzhouse/grants/confirm", { token, confirm: true });
      clearGrantToken();
      invalidateStudentDataCache();
      setDone(true);
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={cn("pb-16", STUDENT_CONTENT_PAD)}>
      <div className="mx-auto w-full max-w-2xl space-y-6 py-6 md:py-8">
        <header className="space-y-2 text-center">
          <h1 className="text-2xl font-bold text-heading sm:text-3xl">ربط حسابك بـ OrderzHouse</h1>
          <p className="mx-auto max-w-md text-sm text-muted-foreground">راجع الحسابين والمسار قبل التأكيد.</p>
        </header>

        {error ? (
          <div role="alert" className="rounded-xl border border-destructive/25 bg-destructive/5 px-4 py-3 text-sm text-destructive">
            {error}
          </div>
        ) : null}

        {done && preview ? (
          <section className="space-y-4 rounded-2xl border border-emerald-200/80 bg-emerald-50/60 p-6 text-center" aria-live="polite">
            <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-600" aria-hidden />
            <h2 className="text-lg font-bold text-emerald-950">تم الربط وتفعيل المسار</h2>
            <p className="text-sm text-emerald-900/85">{preview.course.title}</p>
            <Button asChild size="sm" className="rounded-full px-4">
              <Link href={`/learn/${preview.course.slug}`}>
                ابدأ التعلّم <ArrowLeft className="h-3.5 w-3.5" aria-hidden />
              </Link>
            </Button>
          </section>
        ) : preview ? (
          <section className="space-y-4 rounded-2xl border border-border/70 bg-card p-5 shadow-sm">
            <dl className="divide-y divide-border/60 text-sm">
              <Row label="حساب OrderzHouse" value={preview.orderzhouseAccount ?? "غير مذكور في الطلب"} />
              <Row label="حسابك في StudyzHouse" value={`${preview.studyzhouseAccount.fullName} — ${preview.studyzhouseAccount.email}`} />
              <Row label="المسار" value={preview.course.title} />
            </dl>
            <p className="rounded-xl bg-muted/40 p-3 text-xs leading-relaxed text-muted-foreground">
              بعد التأكيد يستلم OrderzHouse حالة تأهيلك في هذا المسار فقط: عدد الدروس والمهام المنجزة، وحالة الاختبار النهائي، وحالة التأهيل. لا نرسل ملفاتك أو حلولك أو بياناتك المالية.
            </p>
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} className="mt-1 h-4 w-4 accent-[hsl(var(--primary))]" />
              <span>أنا من طلب هذا الرابط من OrderzHouse، والحسابان المذكوران أعلاه لي، وأوافق على ربطهما.</span>
            </label>
            <Button className="w-full gap-1 rounded-full" disabled={!agreed || busy} onClick={() => void confirm()}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Link2 className="h-4 w-4" aria-hidden />}
              تأكيد الربط وتفعيل المسار
            </Button>
            <p className="text-center text-xs text-muted-foreground">إذا وصلك الرابط من شخص آخر أو لم تتعرف على الحساب، فلا تؤكد وأغلق الصفحة.</p>
          </section>
        ) : error ? null : (
          <div className="h-48 animate-pulse rounded-2xl bg-muted/40" aria-label="جارٍ التحميل" />
        )}
      </div>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-wrap justify-between gap-2 py-2.5">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="font-semibold text-heading">{value}</dd>
    </div>
  );
}
