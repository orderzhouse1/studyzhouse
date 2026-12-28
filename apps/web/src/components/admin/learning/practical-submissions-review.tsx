"use client";

import { ChevronDown, Download, Loader2, RotateCcw } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { fmtDateTime, practicalApi, type AdminSubmission } from "@/lib/learning-intel-admin-api";
import { cn } from "@/lib/utils";

export const SUB_STATUS: Record<string, { label: string; cls: string }> = {
  UPLOADED: { label: "مرفوع", cls: "bg-slate-100 text-slate-700" },
  QUEUED: { label: "في الانتظار", cls: "bg-sky-100 text-sky-800" },
  EVALUATING: { label: "قيد التقييم", cls: "bg-sky-100 text-sky-800" },
  PASSED: { label: "ناجح", cls: "bg-emerald-100 text-emerald-800" },
  REVISION_REQUIRED: { label: "يحتاج تعديل", cls: "bg-amber-100 text-amber-800" },
  PROCESSING_FAILED: { label: "فشل تقني", cls: "bg-red-100 text-red-800" },
  MANUAL_REVIEW_REQUIRED: { label: "مراجعة يدوية", cls: "bg-orange-100 text-orange-800" },
  RESUBMISSION_REQUIRED: { label: "الملف غير صالح للتقييم", cls: "bg-amber-100 text-amber-800" },
};

export function SubmissionsReview({ assignmentId, courseId }: { assignmentId?: string; courseId?: string }) {
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<{ total: number; items: AdminSubmission[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => {
    const q = new URLSearchParams({ page: String(page), pageSize: "20" });
    if (assignmentId) q.set("assignmentId", assignmentId);
    if (courseId) q.set("courseId", courseId);
    if (status) q.set("status", status);
    practicalApi
      .submissions(q)
      .then((r) => (setData(r), setError(null)))
      .catch((e) => setError(e instanceof Error ? e.message : "تعذّر التحميل."));
  }, [assignmentId, courseId, status, page]);
  useEffect(load, [load]);
  useEffect(() => setPage(1), [status]);

  return (
    <div className="space-y-2">
      <select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="الحالة" className="h-9 rounded-xl border border-border bg-background px-2 text-xs">
        <option value="">كل الحالات</option>
        {Object.entries(SUB_STATUS).map(([k, v]) => (
          <option key={k} value={k}>
            {v.label}
          </option>
        ))}
      </select>
      {error ? <p className="text-xs text-destructive">{error}</p> : null}
      {!data ? (
        <div className="h-32 animate-pulse rounded-xl bg-muted/30" />
      ) : data.items.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border p-6 text-center text-xs text-muted-foreground">لا توجد تسليمات.</p>
      ) : (
        <ul className="space-y-2">
          {data.items.map((s) => (
            <SubmissionRow key={s.id} s={s} onChanged={load} showAssignment={!assignmentId} />
          ))}
        </ul>
      )}
      {data && data.total > 20 ? (
        <div className="flex items-center justify-end gap-2 text-xs">
          <button className="rounded border px-2 py-1 disabled:opacity-40" disabled={page <= 1} onClick={() => setPage(page - 1)}>
            السابق
          </button>
          <span>
            {page} / {Math.ceil(data.total / 20)}
          </span>
          <button className="rounded border px-2 py-1 disabled:opacity-40" disabled={page * 20 >= data.total} onClick={() => setPage(page + 1)}>
            التالي
          </button>
        </div>
      ) : null}
    </div>
  );
}

function SubmissionRow({ s, onChanged, showAssignment }: { s: AdminSubmission; onChanged: () => void; showAssignment: boolean }) {
  const [open, setOpen] = useState(false);
  const [score, setScore] = useState<number | "">(s.finalScore ?? "");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const st = SUB_STATUS[s.status] ?? { label: s.status, cls: "bg-muted" };
  const ev = s.evaluations[0];
  async function act(fn: () => Promise<unknown>) {
    setBusy(true);
    setMsg(null);
    try {
      await fn();
      onChanged();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "تعذّر التنفيذ.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <li className="rounded-xl border border-border bg-background p-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="font-semibold text-heading">
            {s.student.fullName} <span className="font-normal text-muted-foreground" dir="ltr">{s.student.email}</span>
          </p>
          <p className="text-[0.6875rem] text-muted-foreground">
            {showAssignment ? `${s.assignment.title} · ` : ""}المحاولة {s.attemptNo} · نسخة {s.version} · {fmtDateTime(s.createdAt)}
            {s.job?.lastError ? ` · آخر خطأ: ${s.job.lastError.slice(0, 80)}` : ""}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {s.finalScore != null ? <span className="text-base font-extrabold tabular-nums">{s.finalScore}/100</span> : null}
          <span className={cn("rounded-full px-2 py-0.5 font-semibold", st.cls)}>{st.label}</span>
          <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} aria-label="التفاصيل" className="rounded p-1 hover:bg-muted">
            <ChevronDown className={cn("h-4 w-4 transition", open && "rotate-180")} />
          </button>
        </div>
      </div>
      {open ? (
        <div className="mt-3 space-y-3 border-t border-border/60 pt-3">
          {s.fileName ? (
            <a href={practicalApi.submissionFileUrl(s.id)} className="inline-flex items-center gap-1 font-semibold text-primary hover:underline">
              <Download className="h-3.5 w-3.5" /> {s.fileName}
            </a>
          ) : null}
          {s.evaluations.map((e, i) => (
            <div key={e.id} className="rounded-lg bg-muted/30 p-2">
              <p className="font-semibold">
                تقييم آلي {i === 0 ? "(الأحدث)" : ""}: {e.totalScore}/100 · {e.isMock ? "مزوّد اختبار" : e.model} · {fmtDateTime(e.createdAt)}
                {e.needsManualReview ? " · طلب مراجعة يدوية" : ""}
              </p>
              <ul className="mt-1 space-y-0.5">
                {e.result.criteria?.map((c) => (
                  <li key={c.key}>
                    {c.title}: {c.earnedPoints}/{c.maxPoints}
                    {c.lostPoints ? <span className="text-amber-800"> — {c.lostPointsReason}</span> : null}
                  </li>
                ))}
              </ul>
              {e.result.issues?.length ? <p className="mt-1 text-amber-800">ملاحظات: {e.result.issues.join(" · ")}</p> : null}
            </div>
          ))}
          {s.reviews.map((r) => (
            <p key={r.id} className="rounded-lg bg-violet-50 p-2 text-violet-900">
              مراجعة يدوية: {r.previousScore ?? "—"} ← {r.newScore} — {r.reason} ({fmtDateTime(r.createdAt)})
            </p>
          ))}
          {!ev && (s.status === "PROCESSING_FAILED" || s.status === "MANUAL_REVIEW_REQUIRED") ? (
            <Button size="sm" variant="outline" disabled={busy} onClick={() => void act(() => practicalApi.requeue(s.id))}>
              <RotateCcw className="h-3.5 w-3.5" /> إعادة جدولة التقييم الآلي
            </Button>
          ) : null}
          <div className="grid gap-2 sm:grid-cols-[6rem_1fr_auto]">
            <input type="number" min={0} max={100} value={score} onChange={(e) => setScore(e.target.value === "" ? "" : Number(e.target.value))} aria-label="الدرجة المعتمدة" placeholder="الدرجة" className="h-9 rounded-lg border border-border bg-background px-2" />
            <input value={reason} onChange={(e) => setReason(e.target.value)} aria-label="سبب المراجعة" placeholder="سبب المراجعة (إلزامي، يُسجَّل)" className="h-9 rounded-lg border border-border bg-background px-2" />
            <Button size="sm" disabled={busy || score === "" || reason.trim().length < 5} onClick={() => void act(() => practicalApi.review(s.id, Number(score), reason.trim()))}>
              {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null} اعتماد مراجعة يدوية
            </Button>
          </div>
          <p className="text-[0.625rem] text-muted-foreground">المراجعة اليدوية تُحفظ منفصلة ولا تحذف التقييم الآلي الأصلي.</p>
          {msg ? <p className="text-destructive">{msg}</p> : null}
        </div>
      ) : null}
    </li>
  );
}
