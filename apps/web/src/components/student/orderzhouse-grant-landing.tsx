"use client";

import { ArrowLeft, Loader2, LogIn, UserPlus } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import { SiteLogo } from "@/components/layout/site-logo";
import { Button } from "@/components/ui/button";
import { fetchMe, logoutRequest } from "@/lib/auth-api";
import { ORDERZHOUSE_CONFIRM_PATH, readGrantToken, saveGrantTokenFromHash } from "@/lib/orderzhouse-grant";
import { invalidateStudentDataCache } from "@/lib/student-client-api";
import { linkingAuthHref } from "@/lib/use-linking-flow";

type View = { kind: "loading" } | { kind: "invalid" } | { kind: "guest" } | { kind: "student"; name: string; email: string } | { kind: "staff" };

const STEPS = ["ادخل إلى حسابك في StudyzHouse أو أنشئ حسابًا مجانيًا.", "وافق على الربط وانسخ رمز التأكيد.", "أدخل الرمز في صفحة OrderzHouse المفتوحة لديك، فتُفتح دورتك هنا."];

/**
 * Public entry for links issued by OrderzHouse. The token arrives in the URL fragment (never sent to a server or
 * written to access logs); it is kept for this tab only, removed from the address bar, and confirmed after sign-in.
 */
export function OrderzhouseGrantLanding(): React.ReactElement {
  const done = useRef(false);
  const [view, setView] = useState<View>({ kind: "loading" });
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (done.current) return;
    done.current = true;
    const hash = window.location.hash;
    const ok = hash ? saveGrantTokenFromHash(hash) : readGrantToken() !== null; // no hash: this page was reloaded
    window.history.replaceState(null, "", window.location.pathname);
    if (!ok) {
      setView({ kind: "invalid" });
      return;
    }
    fetchMe()
      .then((u) => setView(!u ? { kind: "guest" } : u.role === "STUDENT" ? { kind: "student", name: u.fullName, email: u.email } : { kind: "staff" }))
      .catch(() => setView({ kind: "guest" }));
  }, []);

  async function useAnotherAccount() {
    setBusy(true);
    const ok = await logoutRequest().catch(() => false);
    setBusy(false);
    if (!ok) return;
    invalidateStudentDataCache();
    setView({ kind: "guest" });
  }

  return (
    <main className="flex min-h-screen flex-col items-center bg-muted/30 px-4 py-8 sm:justify-center sm:py-12" dir="rtl">
      <div className="w-full max-w-xl space-y-6 rounded-3xl border border-border/70 bg-card p-5 shadow-sm sm:p-8">
        <div className="flex items-center justify-center gap-3 border-b border-border/60 pb-5 sm:gap-6">
          <Image src="/partners/orderzhouse.png" alt="OrderzHouse" width={2172} height={724} className="h-10 w-auto object-contain sm:h-14" priority />
          <ArrowLeft className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden />
          <SiteLogo priority imageClassName="h-8 sm:h-10" />
        </div>

        {view.kind === "loading" ? (
          <p className="flex min-h-48 items-center justify-center gap-2 text-sm text-muted-foreground" role="status">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> جارٍ التحميل…
          </p>
        ) : view.kind === "invalid" ? (
          <div className="space-y-2 py-6 text-center">
            <h1 className="text-xl font-bold text-heading">الرابط غير صالح</h1>
            <p className="text-sm leading-relaxed text-muted-foreground">ارجع إلى حسابك في OrderzHouse وافتح رابط التأهيل من هناك مرة أخرى.</p>
          </div>
        ) : (
          <>
            <div className="space-y-3 text-center">
              <h1 className="text-balance text-2xl font-bold text-heading sm:text-3xl">مرحبًا بك في StudyzHouse</h1>
              <p className="text-pretty text-sm leading-relaxed text-muted-foreground sm:text-base">
                StudyzHouse منصة تعليمية مستقلة عن OrderzHouse، وفيها تدرس دورة التأهيل المهني. حسابك في OrderzHouse لا يعمل هنا، فتحتاج إلى حساب خاص بالمنصة.
              </p>
            </div>

            {view.kind === "guest" ? (
              <div className="grid gap-4 sm:grid-cols-2">
                <Choice title="لديك حساب في StudyzHouse؟">
                  <Button asChild className="h-12 w-full rounded-xl text-base font-semibold">
                    <Link href={linkingAuthHref("/login")}>
                      <LogIn className="h-4 w-4" aria-hidden /> تسجيل الدخول
                    </Link>
                  </Button>
                </Choice>
                <Choice title="جديد في StudyzHouse؟">
                  <Button asChild variant="outline" className="h-12 w-full rounded-xl border-primary text-base font-semibold text-primary">
                    <Link href={linkingAuthHref("/signup")}>
                      <UserPlus className="h-4 w-4" aria-hidden /> إنشاء حساب مجاني
                    </Link>
                  </Button>
                </Choice>
              </div>
            ) : (
              <div className="space-y-3 rounded-2xl border border-border/70 p-4 text-center">
                {view.kind === "student" ? (
                  <>
                    <p className="text-sm text-muted-foreground">أنت داخل بحساب</p>
                    <p className="break-words font-semibold text-heading">
                      {view.name} <bdi className="block break-all text-sm font-normal text-muted-foreground">{view.email}</bdi>
                    </p>
                    <Button asChild className="h-12 w-full rounded-xl text-base font-semibold">
                      <Link href={ORDERZHOUSE_CONFIRM_PATH}>متابعة بهذا الحساب</Link>
                    </Button>
                  </>
                ) : (
                  <p className="text-sm text-heading">أنت داخل بحساب إداري، والربط متاح لحسابات الطلاب فقط.</p>
                )}
                <Button type="button" variant="ghost" className="h-11 w-full rounded-xl" disabled={busy} onClick={() => void useAnotherAccount()}>
                  {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null} استخدام حساب آخر
                </Button>
              </div>
            )}

            <ol className="space-y-3 rounded-2xl bg-muted/40 p-4 text-sm leading-relaxed text-heading">
              {STEPS.map((s, i) => (
                <li key={s} className="flex items-start gap-3">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-bold text-primary-foreground">{i + 1}</span>
                  <span>{s}</span>
                </li>
              ))}
            </ol>
            <p className="text-center text-xs leading-relaxed text-muted-foreground">أبقِ صفحة OrderzHouse مفتوحة ولا تحدّثها. وافق على الربط خلال 30 دقيقة من إصدار الرابط.</p>
          </>
        )}
      </div>
    </main>
  );
}

function Choice({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col justify-between gap-3 rounded-2xl border border-border/70 p-4 text-center">
      <h2 className="text-sm font-semibold text-heading">{title}</h2>
      {children}
    </section>
  );
}
