"use client";

import { ArrowLeft, Check, CheckCircle2, Copy, Link2, Loader2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { STUDENT_CONTENT_PAD } from "@/components/student/student-dashboard-ui";
import { Button } from "@/components/ui/button";
import { clearGrantToken, clearPendingConsent, readGrantToken, readPendingConsent, savePendingConsent } from "@/lib/orderzhouse-grant";
import { StudentApiError, invalidateStudentDataCache, studentFetchJson } from "@/lib/student-client-api";
import { cn } from "@/lib/utils";

type Preview = {
  course: { title: string; slug: string };
  linkReference: string;
  studyzhouseAccount: { fullName: string; email: string };
  alreadyEnrolled: boolean;
  startsNewCycle: boolean;
  expiresAt: string;
};
type Consent = { linkReference: string; confirmationCode: string; confirmationExpiresAt: string };
type LinkStatus = { status: "NONE" | "AWAITING_OH_CONFIRMATION" | "ACTIVE"; linkReference: string | null; confirmationExpiresAt: string | null; course: { title: string; slug: string } | null };

const post = <T,>(path: string, body: unknown) =>
  studentFetchJson<{ data: T }>(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.data);

const messageOf = (e: unknown) => (e instanceof StudentApiError ? e.message : "تعذّر إكمال الطلب. حاول مرة أخرى.");

const getStatus = () => studentFetchJson<{ data: LinkStatus }>("/student/orderzhouse/link").then((r) => r.data);

/**
 * Step two of linking: the student agrees here and receives a short code to enter in their own OrderzHouse session.
 * The link and the enrollment exist only after OrderzHouse confirms that code.
 */
export function OrderzhouseConfirmPanel(): React.ReactElement {
  const router = useRouter();
  const wasWaiting = useRef(false);
  const [token, setToken] = useState<string | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [consent, setConsent] = useState<Consent | null>(null);
  const [link, setLink] = useState<LinkStatus | null>(null);
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const t = readGrantToken();
    if (t) {
      setToken(t);
      post<Preview>("/student/orderzhouse/grants/preview", { token: t })
        .then(setPreview)
        .catch((e) => {
          setError(messageOf(e));
          if (e instanceof StudentApiError && e.code === "INVALID_GRANT") clearGrantToken();
        });
      return;
    }
    const pending = readPendingConsent<Consent>();
    if (pending) wasWaiting.current = true;
    setConsent(pending);
    getStatus()
      .then((s) => {
        setLink(s);
        if (s.status === "NONE") setError("لا يوجد طلب ربط مفتوح. افتح رابط التأهيل من حسابك في OrderzHouse.");
      })
      .catch((e) => setError(messageOf(e)));
  }, []);

  const waiting = consent !== null || link?.status === "AWAITING_OH_CONFIRMATION";
  useEffect(() => {
    if (!waiting || link?.status === "ACTIVE") return;
    wasWaiting.current = true;
    const check = () => {
      getStatus()
        .then((s) => {
          setLink(s);
          if (s.status === "ACTIVE") invalidateStudentDataCache();
          if (s.status !== "AWAITING_OH_CONFIRMATION") {
            clearPendingConsent();
            setConsent(null);
          }
          if (s.status === "NONE") setError("انتهت صلاحية الرمز أو أُلغي الطلب. اطلب رابطًا جديدًا من حسابك في OrderzHouse.");
        })
        .catch(() => undefined); // the next tick tries again
    };
    const id = window.setInterval(check, 5000);
    // Browsers slow down hidden tabs, so check at once when the student comes back from OrderzHouse.
    const onVisible = () => document.visibilityState === "visible" && check();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [waiting, link?.status]);

  // Open the course only when the confirmation happened during this visit, not each time a linked student looks here.
  const activeSlug = link?.status === "ACTIVE" ? link.course?.slug : undefined;
  useEffect(() => {
    if (!activeSlug || !wasWaiting.current) return;
    clearPendingConsent();
    invalidateStudentDataCache();
    const id = window.setTimeout(() => router.replace(`/learn/${activeSlug}`), 2500);
    return () => window.clearTimeout(id);
  }, [activeSlug, router]);

  async function agree() {
    if (!token || !agreed) return;
    setBusy(true);
    setError(null);
    try {
      const c = await post<Consent>("/student/orderzhouse/grants/consent", { token, consent: true });
      clearGrantToken();
      savePendingConsent(c);
      setPreview(null);
      setConsent(c);
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }

  const expiresAt = consent?.confirmationExpiresAt ?? link?.confirmationExpiresAt;
  return (
    <div className={cn("pb-16 pt-[7.5rem] md:pt-0", STUDENT_CONTENT_PAD)}>
      <div className="mx-auto w-full max-w-2xl space-y-6 py-6 md:py-8">
        <header className="space-y-2 text-center">
          <h1 className="text-2xl font-bold text-heading sm:text-3xl">ربط حسابك بـ OrderzHouse</h1>
        </header>

        {error ? (
          <div role="alert" className="rounded-xl border border-destructive/25 bg-destructive/5 px-4 py-3 text-sm text-destructive">
            {error}
          </div>
        ) : null}

        {link?.status === "ACTIVE" && link.course ? (
          <section className="space-y-4 rounded-2xl border border-emerald-200/80 bg-emerald-50/60 p-6 text-center" aria-live="polite">
            <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-600" aria-hidden />
            <h2 className="text-lg font-bold text-emerald-950">تم الربط وتفعيل المسار</h2>
            <p className="text-sm leading-relaxed text-emerald-950">أكمل الدروس من موقع StudyzHouse في المتصفح، على الحاسوب أو الهاتف. مشاهدة الفيديو في تطبيق StudyzHouse لا تُحتسب في التأهيل.</p>
            <p className="text-sm font-semibold text-emerald-950">{link.course.title}</p>
            {wasWaiting.current ? <p className="text-sm text-emerald-950">جارٍ فتح الدورة…</p> : null}
            <Button asChild size="sm" className="rounded-full px-4">
              <Link href={`/learn/${link.course.slug}`}>
                ابدأ التعلّم <ArrowLeft className="h-3.5 w-3.5" aria-hidden />
              </Link>
            </Button>
          </section>
        ) : waiting ? (
          <section className="space-y-4 rounded-2xl border border-border/70 bg-card p-6 text-center shadow-sm" aria-live="polite">
            <h2 className="text-lg font-bold text-heading">بقيت خطوة واحدة في OrderzHouse</h2>
            {consent ? (
              <>
                <p className="text-sm text-muted-foreground">رمز التأكيد</p>
                <p dir="ltr" className="select-all break-all rounded-2xl border-2 border-dashed border-primary/40 bg-primary/5 px-3 py-5 font-mono text-2xl font-bold tracking-[0.12em] text-heading sm:text-4xl">
                  {consent.confirmationCode}
                </p>
                <CopyCode code={consent.confirmationCode} />
                <ol className="list-inside list-decimal space-y-1.5 rounded-xl bg-muted/40 p-4 text-start text-sm leading-relaxed text-heading">
                  <li>ارجع إلى صفحة OrderzHouse الأصلية التي بدأت منها.</li>
                  <li>لا تحدّث تلك الصفحة ولا تفتحها من جديد.</li>
                  <li>أدخل الرمز فيها وأكّد الربط، ثم عد إلى هنا لتُفتح دورتك.</li>
                </ol>
                <p className="text-xs text-muted-foreground">لا ترسل الرمز إلى أي شخص. من يُدخله يربط حسابه بتأهيلك.</p>
              </>
            ) : (
              <p className="text-sm text-muted-foreground">ظهر الرمز في الصفحة التي وافقت منها فقط. إن أغلقتها فاطلب رابطًا جديدًا من OrderzHouse.</p>
            )}
            {expiresAt ? <p className="text-sm">صالح حتى {new Date(expiresAt).toLocaleTimeString("ar", { hour: "2-digit", minute: "2-digit" })}</p> : null}
            <p className="flex items-center justify-center gap-2 text-xs text-muted-foreground" role="status">
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> بانتظار التأكيد. أبقِ هذه الصفحة مفتوحة.
            </p>
          </section>
        ) : preview ? (
          <section className="space-y-4 rounded-2xl border border-border/70 bg-card p-5 shadow-sm">
            <dl className="divide-y divide-border/60 text-sm">
              <Row label="رقم طلب الربط" value={preview.linkReference} ltr />
              <Row label="حسابك في StudyzHouse" value={`${preview.studyzhouseAccount.fullName} (${preview.studyzhouseAccount.email})`} />
              <Row label="المسار" value={preview.course.title} />
            </dl>
            <Link href="/integrations/orderzhouse" className="inline-block text-sm font-semibold text-primary hover:underline">
              ليس هذا حسابك؟ استخدم حسابًا آخر
            </Link>
            <p className="text-sm text-muted-foreground">قارن رقم الطلب بالرقم الظاهر في حسابك على OrderzHouse. إن اختلف الرقمان فلا توافق.</p>
            <p className="rounded-xl bg-muted/40 p-3 text-xs leading-relaxed text-muted-foreground">
              بعد إتمام الربط يستلم OrderzHouse حالة تأهيلك في هذا المسار فقط: عدد الدروس والمهام المنجزة، وحالة الاختبار النهائي، وحالة التأهيل. لا نرسل ملفاتك أو حلولك أو درجاتك أو بياناتك المالية.
            </p>
            {preview.startsNewCycle ? (
              <p className="rounded-xl border border-amber-300/70 bg-amber-50 p-3 text-sm text-amber-950">
                سبق أن رُبط هذا المسار بحساب OrderzHouse وانتهى الربط. لن يُحتسب ما أنجزته سابقًا للتأهيل: ستبدأ الدروس والمهام والاختبار من جديد.
              </p>
            ) : null}
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} className="mt-1 h-4 w-4 accent-[hsl(var(--primary))]" />
              <span>أنا من طلب هذا الربط من حسابي في OrderzHouse، وأوافق على ربطه بحسابي هذا.</span>
            </label>
            <Button className="w-full gap-1 rounded-full" disabled={!agreed || busy} onClick={() => void agree()}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Link2 className="h-4 w-4" aria-hidden />}
              أوافق، أظهر رمز التأكيد
            </Button>
            <p className="text-center text-xs text-muted-foreground">إذا وصلك الرابط من شخص آخر فأغلق الصفحة.</p>
          </section>
        ) : error ? null : (
          <div className="h-48 animate-pulse rounded-2xl bg-muted/40" aria-label="جارٍ التحميل" />
        )}
      </div>
    </div>
  );
}

function CopyCode({ code }: { code: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      setState("copied");
    } catch {
      setState("failed");
    }
  }
  return (
    <div className="space-y-2" aria-live="polite">
      <Button type="button" className="h-12 w-full rounded-xl text-base font-semibold sm:w-auto sm:min-w-56" onClick={() => void copy()}>
        {state === "copied" ? <Check className="h-4 w-4" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />}
        {state === "copied" ? "تم نسخ الرمز" : "نسخ الرمز"}
      </Button>
      {state === "failed" ? <p className="text-sm text-destructive">تعذّر النسخ. حدّد الرمز وانسخه يدويًا.</p> : null}
    </div>
  );
}

function Row({ label, value, ltr }: { label: string; value: string; ltr?: boolean }) {
  return (
    <div className="flex flex-wrap justify-between gap-2 py-2.5">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className={cn("font-semibold text-heading", ltr && "font-mono")} dir={ltr ? "ltr" : undefined}>{value}</dd>
    </div>
  );
}
