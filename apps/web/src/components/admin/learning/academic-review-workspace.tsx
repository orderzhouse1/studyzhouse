"use client";

import { AlertTriangle, CheckCircle2, ClipboardCheck, ExternalLink, FileText, Loader2, Lock, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import { practicalApi, type AcademicReviewCourse } from "@/lib/learning-intel-admin-api";
import { cn } from "@/lib/utils";

type Filter = "all" | "needs" | "approved" | "published";

const STATUS: Record<string, { label: string; cls: string }> = {
  DRAFT: { label: "مسودة", cls: "bg-slate-100 text-slate-700" },
  PUBLISHED: { label: "منشورة", cls: "bg-emerald-100 text-emerald-800" },
  ARCHIVED: { label: "مؤرشفة", cls: "bg-muted text-muted-foreground" },
};

/**
 * Centralized academic review: every practical assignment across courses, its readiness and what
 * is missing. Approval only removes the draft marker; publishing stays a separate, explicit step
 * in the assignment editor.
 */
export function AcademicReviewWorkspace({ root }: { root: "/admin" | "/super-admin" }) {
  const [data, setData] = useState<AcademicReviewCourse[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("needs");
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    try {
      setData((await practicalApi.academicReview()).courses);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "تعذّر تحميل المراجعة الأكاديمية.");
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const totals = useMemo(() => {
    const c = data ?? [];
    return {
      courses: c.length,
      total: c.reduce((s, x) => s + x.total, 0),
      approved: c.reduce((s, x) => s + x.approved, 0),
      published: c.reduce((s, x) => s + x.published, 0),
      ready: c.reduce((s, x) => s + x.ready, 0),
    };
  }, [data]);

  async function approve(id: string, title: string) {
    if (!window.confirm(`اعتماد "${title}" أكاديميًا؟\nيؤكد هذا أنك راجعت التعليمات والإجابة النموذجية ومعايير التقييم. لن تُنشر المهمة للطلاب حتى تنشرها صراحةً.`)) return;
    setBusy(id);
    setMsg(null);
    try {
      await practicalApi.approveAcademic(id);
      await load();
      setMsg({ ok: true, text: "تم الاعتماد الأكاديمي. المهمة ما زالت مسودة غير ظاهرة للطلاب حتى تنشرها." });
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : "تعذّر الاعتماد." });
    } finally {
      setBusy(null);
    }
  }

  const match = (a: AcademicReviewCourse["assignments"][number]) =>
    (filter === "all" ||
      (filter === "needs" && a.needsAcademicApproval) ||
      (filter === "approved" && !a.needsAcademicApproval && a.status !== "PUBLISHED") ||
      (filter === "published" && a.status === "PUBLISHED")) &&
    (!q.trim() || `${a.title} ${a.lessonTitle}`.includes(q.trim()));

  return (
    <div className="space-y-5" dir="rtl">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-extrabold text-heading">
            <ClipboardCheck className="h-5 w-5 text-primary" /> المراجعة الأكاديمية للمهام العملية
          </h1>
          <p className="mt-1 max-w-3xl text-xs text-muted-foreground">
            راجع كل مسودة: التعليمات، ملف التاسك، الإجابة النموذجية الخاصة، ومعايير التقييم (مجموعها 100). الاعتماد الأكاديمي لا ينشر المهمة؛ النشر خطوة منفصلة من محرر المهمة.
          </p>
        </div>
        <Link href={`${root}/practical-assignments`} className="text-xs font-semibold text-muted-foreground hover:text-primary">
          ← المهام العملية والتقييم الآلي
        </Link>
      </header>

      <p className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
        المسودات المولّدة أُعدّت من عناوين الدروس وهيكل الكورس فقط، دون الاطلاع على فيديوهات الدروس أو ملفات التمارين. تأكد من مطابقة كل مهمة لمحتوى الدرس الفعلي قبل الاعتماد.
      </p>

      {error ? <p className="text-sm text-destructive">{error}</p> : null}
      {msg ? <p className={cn("text-sm", msg.ok ? "text-emerald-700" : "text-destructive")}>{msg.text}</p> : null}

      {data ? (
        <>
          <section className="grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3 lg:grid-cols-5">
            <Kpi label="الكورسات" value={totals.courses} />
            <Kpi label="إجمالي المهام" value={totals.total} />
            <Kpi label="معتمدة أكاديميًا" value={`${totals.approved} / ${totals.total}`} />
            <Kpi label="جاهزة للنشر" value={totals.ready} />
            <Kpi label="منشورة للطلاب" value={totals.published} />
          </section>

          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                ["needs", "بانتظار الاعتماد"],
                ["approved", "معتمدة غير منشورة"],
                ["published", "منشورة"],
                ["all", "الكل"],
              ] as [Filter, string][]
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setFilter(k)}
                aria-pressed={filter === k}
                className={cn("rounded-full border px-3 py-1 text-xs font-semibold", filter === k ? "border-primary bg-primary text-primary-foreground" : "border-border bg-background hover:border-primary/40")}
              >
                {label}
              </button>
            ))}
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="بحث بعنوان المهمة أو الدرس" className="h-8 min-w-[14rem] rounded-xl border border-border bg-background px-2 text-xs" aria-label="بحث" />
          </div>

          {data.every((c) => !c.assignments.some(match)) ? (
            <p className="rounded-2xl border border-dashed border-border bg-card px-4 py-8 text-center text-sm text-muted-foreground">لا توجد مهام تطابق هذا التصنيف أو البحث.</p>
          ) : null}

          {data.map((c) => {
            const rows = c.assignments.filter(match);
            if (rows.length === 0 && (filter !== "all" || q.trim())) return null;
            const readyPct = c.total ? Math.round((c.approved / c.total) * 100) : 0;
            return (
              <section key={c.course.id} className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-muted/30 px-4 py-3">
                  <div>
                    <h2 className="text-sm font-bold text-heading">{c.course.title}</h2>
                    <p className="text-[0.6875rem] text-muted-foreground">
                      {c.total} مهمة · {c.approved} معتمدة · {c.ready} جاهزة · {c.published} منشورة · {c.required} إلزامية · التأهيل {c.qualificationEnabled ? "مُفعّل" : "غير مُفعّل"}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <div className="h-2 w-32 overflow-hidden rounded-full bg-muted" aria-label={`نسبة الاعتماد ${readyPct}%`}>
                      <div className="h-full bg-emerald-500" style={{ width: `${readyPct}%` }} />
                    </div>
                    <Link href={`${root}/practical-assignments/${c.course.id}`} className="inline-flex items-center gap-1 text-xs font-semibold text-primary">
                      إدارة الكورس <ExternalLink className="h-3 w-3" />
                    </Link>
                  </div>
                </div>
                {rows.length === 0 ? (
                  <p className="px-4 py-3 text-xs text-muted-foreground">لا توجد مهام ضمن هذا التصنيف.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead className="text-muted-foreground">
                        <tr className="border-b border-border/60">
                          <th className="px-4 py-2 text-start">المهمة والدرس</th>
                          <th className="px-2 py-2 text-start">الحالة</th>
                          <th className="px-2 py-2 text-start">المعايير</th>
                          <th className="px-2 py-2 text-start">الملفات</th>
                          <th className="px-2 py-2 text-start">إلزامية</th>
                          <th className="px-2 py-2 text-start">الناقص</th>
                          <th className="px-4 py-2 text-start">إجراء</th>
                        </tr>
                      </thead>
                      <tbody>
                        {rows.map((a) => (
                          <tr key={a.id} className="border-b border-border/40 align-top last:border-0">
                            <td className="px-4 py-2">
                              <p className="font-semibold text-heading">{a.title}</p>
                              <p className="text-[0.6875rem] text-muted-foreground">درس: {a.lessonTitle}</p>
                            </td>
                            <td className="px-2 py-2">
                              <span className={cn("rounded-full px-1.5 py-px font-semibold", STATUS[a.status]?.cls)}>{STATUS[a.status]?.label}</span>
                              <p className="mt-1 text-[0.6875rem]">
                                {a.needsAcademicApproval ? (
                                  <span className="text-amber-700">بانتظار اعتماد أكاديمي</span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 text-emerald-700">
                                    <ShieldCheck className="h-3 w-3" /> معتمدة
                                  </span>
                                )}
                              </p>
                            </td>
                            <td className="px-2 py-2 tabular-nums">
                              <span className={cn("font-semibold", a.rubricTotal === 100 ? "text-emerald-700" : "text-destructive")}>{a.rubricTotal}/100</span>
                              <p className="text-[0.6875rem] text-muted-foreground">{a.criteriaCount} معايير</p>
                            </td>
                            <td className="px-2 py-2 text-[0.6875rem]">
                              <p className="flex items-center gap-1">
                                <FileText className="h-3 w-3" /> تاسك: {a.hasTaskFile ? "ملف مرفوع" : "تعليمات نصية"}
                              </p>
                              <p className="flex items-center gap-1">
                                <Lock className="h-3 w-3" /> إجابة نموذجية: {a.hasModelAnswer ? "موجودة (خاصة)" : "ناقصة"}
                              </p>
                            </td>
                            <td className="px-2 py-2">{a.isRequired ? "نعم" : "لا"}</td>
                            <td className="px-2 py-2 text-[0.6875rem] text-muted-foreground">
                              {a.missing.length ? a.missing.join("، ") : <CheckCircle2 className="h-4 w-4 text-emerald-600" aria-label="مكتملة" />}
                            </td>
                            <td className="px-4 py-2">
                              <div className="flex flex-col gap-1">
                                <Link href={`${root}/practical-assignments/${c.course.id}?assignment=${a.id}`} className="inline-flex items-center gap-1 font-semibold text-primary">
                                  مراجعة وتعديل <ExternalLink className="h-3 w-3" />
                                </Link>
                                {a.needsAcademicApproval ? (
                                  <Button size="sm" variant="outline" disabled={busy === a.id || a.rubricTotal !== 100} onClick={() => void approve(a.id, a.title)} title={a.rubricTotal !== 100 ? "اجعل مجموع المعايير 100 أولًا" : undefined}>
                                    {busy === a.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ShieldCheck className="h-3.5 w-3.5" />} اعتماد أكاديمي
                                  </Button>
                                ) : null}
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            );
          })}
        </>
      ) : !error ? (
        <div className="h-40 animate-pulse rounded-2xl bg-muted/30" aria-label="جارٍ التحميل" />
      ) : null}
    </div>
  );
}

function Kpi({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-border bg-card p-3">
      <p className="text-[0.6875rem] font-semibold text-muted-foreground">{label}</p>
      <p className="mt-1 text-lg font-extrabold tabular-nums text-heading">{value}</p>
    </div>
  );
}
