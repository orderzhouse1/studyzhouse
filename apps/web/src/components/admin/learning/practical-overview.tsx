"use client";

import { AlertTriangle, CheckCircle2, Cpu, Sparkles } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";

import { AiActivationCard } from "@/components/admin/learning/ai-activation-card";
import { SubmissionsReview } from "@/components/admin/learning/practical-submissions-review";
import { adminFetchJson } from "@/lib/courses-client-api";
import { practicalApi } from "@/lib/learning-intel-admin-api";

type Ops = Awaited<ReturnType<typeof practicalApi.ops>>;
type Ready = Awaited<ReturnType<typeof practicalApi.readiness>>["items"];

export function PracticalOverview({ root }: { root: "/admin" | "/super-admin" }) {
  const [ops, setOps] = useState<Ops | null>(null);
  const [ready, setReady] = useState<Ready | null>(null);
  const [courses, setCourses] = useState<{ id: string; title: string }[]>([]);
  const [pick, setPick] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const fail = (e: unknown) => setError(e instanceof Error ? e.message : "تعذّر التحميل.");
    practicalApi.ops().then(setOps).catch(fail);
    practicalApi.readiness().then((r) => setReady(r.items)).catch(fail);
    void adminFetchJson<{ data: { items: { id: string; title: string }[] } }>("/admin/courses?page=1&pageSize=100")
      .then((r) => setCourses(r.data.items))
      .catch(() => {});
  }, []);

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-extrabold text-heading">
            <Sparkles className="h-5 w-5 text-primary" /> المهام العملية والتقييم الآلي
          </h1>
          <p className="mt-1 text-xs text-muted-foreground">جاهزية المهام لكل كورس، حالة طابور التقييم، ومراجعة التسليمات.</p>
        </div>
        <div className="flex items-center gap-2">
          <select value={pick} onChange={(e) => setPick(e.target.value)} aria-label="اختر كورسًا" className="h-9 min-w-[14rem] rounded-xl border border-border bg-background px-2 text-xs">
            <option value="">إدارة مهام كورس…</option>
            {courses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.title}
              </option>
            ))}
          </select>
          {pick ? (
            <Link href={`${root}/practical-assignments/${pick}`} className="inline-flex h-9 items-center rounded-xl bg-primary px-3 text-xs font-bold text-primary-foreground">
              فتح
            </Link>
          ) : null}
        </div>
      </header>
      {error ? <p className="text-sm text-destructive">{error}</p> : null}

      {ops ? (
        <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className={`rounded-xl border p-3 ${ops.aiConfigured ? "border-emerald-200 bg-emerald-50/60" : "border-amber-300 bg-amber-50"}`}>
            <p className="flex items-center gap-1 text-[0.6875rem] font-semibold text-muted-foreground">
              <Cpu className="h-3.5 w-3.5" /> مزوّد التقييم
            </p>
            <p className="mt-1 flex items-center gap-1 text-sm font-bold">
              {ops.aiConfigured ? <CheckCircle2 className="h-4 w-4 text-emerald-600" /> : <AlertTriangle className="h-4 w-4 text-amber-600" />}
              {!ops.aiConfigured
                ? "غير مُعدّ على الخادم"
                : ops.provider === "mock"
                  ? "مزوّد اختبار (غير إنتاجي)"
                  : `${ops.provider === "gemini" ? "Gemini" : ops.provider === "openai" ? "OpenAI" : ops.provider} — ${ops.billingStatus === "unverified" ? "التقييم الحقيقي متوقف" : "مُفعّل ضمن ميزانية"}`}
            </p>
            {ops.aiConfigured && ops.billingStatus === "unverified" ? (
              <p className="mt-1 text-[0.625rem] text-amber-800">لن تُرسل حلول الطلاب لأي مزوّد حتى يفعّل مدير النظام التقييم بعد تأكيد الشروط.</p>
            ) : null}
          </div>
          <Kpi label="طابور التقييم" value={`${ops.jobs.QUEUED ?? 0} منتظر · ${ops.jobs.RUNNING ?? 0} جارٍ`} hint={`${ops.jobs.FAILED ?? 0} متعثر`} />
          <Kpi label="تقييمات آخر 30 يومًا" value={ops.last30Days.evaluations} hint={`متوسط ${(ops.last30Days.avgDurationMs / 1000).toFixed(1)} ث · حد يومي ${ops.dailyLimit}`} />
          <Kpi label="الاستهلاك (30 يومًا)" value={`$${ops.last30Days.estimatedCostUsd.toFixed(2)}`} hint={`${ops.last30Days.inputTokens.toLocaleString()} إدخال · ${ops.last30Days.outputTokens.toLocaleString()} إخراج`} />
        </section>
      ) : (
        <div className="h-24 animate-pulse rounded-xl bg-muted" aria-busy="true" aria-label="جارٍ التحميل" />
      )}

      <AiActivationCard canEdit={root === "/super-admin"} onChanged={() => void practicalApi.ops().then(setOps).catch(() => {})} />

      <Link href={`${root}/academic-review`} className="flex items-center justify-between rounded-xl border border-primary/30 bg-primary/5 px-4 py-3 text-sm font-bold text-primary hover:bg-primary/10">
        المراجعة الأكاديمية لكل المهام (اعتماد المسودات قبل النشر) <span aria-hidden>←</span>
      </Link>

      <section className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
        <h2 className="border-b border-border/60 px-4 py-2.5 text-sm font-bold text-heading">جاهزية الكورسات</h2>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[40rem] text-xs">
            <thead className="bg-muted/40 text-muted-foreground">
              <tr>
                <th className="px-4 py-2 text-start">الكورس</th>
                <th className="px-4 py-2 text-start">الدروس</th>
                <th className="px-4 py-2 text-start">المهام</th>
                <th className="px-4 py-2 text-start">جاهزة</th>
                <th className="px-4 py-2 text-start">منشورة</th>
                <th className="px-4 py-2 text-start">بانتظار إجابة نموذجية</th>
                <th className="px-4 py-2 text-start">مسودات بانتظار اعتماد أكاديمي</th>
                <th className="px-4 py-2 text-start">التأهيل</th>
              </tr>
            </thead>
            <tbody>
              {ready === null ? (
                <tr>
                  <td colSpan={8} className="p-4">
                    <div className="h-10 animate-pulse rounded bg-muted/40" />
                  </td>
                </tr>
              ) : ready.length === 0 ? (
                <tr>
                  <td colSpan={8} className="p-6 text-center text-muted-foreground">
                    لا توجد مهام عملية بعد. اختر كورسًا من الأعلى لإضافة مهامه.
                  </td>
                </tr>
              ) : (
                ready.map((r) => (
                  <tr key={r.course.id} className="border-t border-border/60">
                    <td className="px-4 py-2">
                      <Link href={`${root}/practical-assignments/${r.course.id}`} className="font-semibold text-heading hover:text-primary">
                        {r.course.title}
                      </Link>
                    </td>
                    <td className="px-4 py-2 tabular-nums">{r.course.lessons}</td>
                    <td className="px-4 py-2 tabular-nums">{r.assignments}</td>
                    <td className="px-4 py-2 tabular-nums">{r.ready}</td>
                    <td className="px-4 py-2 tabular-nums">{r.published}</td>
                    <td className={`px-4 py-2 tabular-nums ${r.awaitingModelAnswer ? "font-bold text-amber-700" : ""}`}>{r.awaitingModelAnswer}</td>
                    <td className={`px-4 py-2 tabular-nums ${r.awaitingAcademicApproval ? "font-bold text-amber-700" : ""}`}>{r.awaitingAcademicApproval ?? 0}</td>
                    <td className="px-4 py-2">{r.qualificationEnabled ? "مفعّل" : "—"}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className="space-y-2 rounded-2xl border border-border bg-card p-4 shadow-sm">
        <h2 className="text-sm font-bold text-heading">التسليمات</h2>
        <SubmissionsReview />
      </section>
    </div>
  );
}

function Kpi({ label, value, hint }: { label: string; value: React.ReactNode; hint?: string }) {
  return (
    <div className="rounded-xl border border-border bg-card p-3 shadow-sm">
      <p className="text-[0.6875rem] font-semibold text-muted-foreground">{label}</p>
      <p className="mt-1 text-sm font-bold tabular-nums text-heading">{value}</p>
      {hint ? <p className="text-[0.625rem] text-muted-foreground">{hint}</p> : null}
    </div>
  );
}
