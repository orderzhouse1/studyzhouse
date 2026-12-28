"use client";

import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  Download,
  FileText,
  Loader2,
  RotateCcw,
  Sparkles,
  Upload,
  XCircle,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { StudentApiError, studentFetchJson } from "@/lib/student-client-api";
import { cn } from "@/lib/utils";

type Criterion = { key: string; title: string; maxPoints: number; earnedPoints: number; lostPoints: number; feedback: string; lostPointsReason: string; evidence: string[] };
type Attempt = {
  id: string;
  attemptNo: number;
  status: "UPLOADED" | "QUEUED" | "EVALUATING" | "PASSED" | "REVISION_REQUIRED" | "PROCESSING_FAILED" | "MANUAL_REVIEW_REQUIRED" | "RESUBMISSION_REQUIRED";
  fileName: string | null;
  createdAt: string;
  finalScore: number | null;
  evaluation: null | {
    totalScore: number;
    passed: boolean;
    isMock: boolean;
    criteria: Criterion[];
    strengths: string[];
    issues: string[];
    missingRequirements: string[];
    improvementSuggestions: string[];
    overallFeedback: string;
  };
  review: null | { newScore: number; reason: string; createdAt: string };
};
type Assignment = {
  id: string;
  title: string;
  instructions: string;
  isRequired: boolean;
  aiEnabled: boolean;
  evaluationAvailable?: boolean;
  passThreshold: number;
  allowedFormats: string[];
  maxFileBytes: number;
  maxAttempts: number | null;
  allowTextResponse: boolean;
  criteria: { key: string; title: string; description: string; maxPoints: number }[];
  files: { id: string; fileName: string; size: number }[];
  attemptsUsed: number;
  passed: boolean;
  attempts: Attempt[];
};

const IN_FLIGHT = new Set(["UPLOADED", "QUEUED", "EVALUATING"]);
const ACCEPT: Record<string, string> = {
  pdf: ".pdf,application/pdf",
  docx: ".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  txt: ".txt,text/plain",
};

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(new Error("تعذّرت قراءة الملف."));
    r.readAsDataURL(file);
  });
}

const fmtSize = (b: number) => (b > 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1)} م.ب` : `${Math.max(1, Math.round(b / 1024))} ك.ب`);

type StudentQualification = {
  status: string;
  enabled: boolean;
  tasks: { title: string; required: boolean; passed: boolean; attempts: number; bestScore: number | null }[];
  missingRequired: string[];
  failedRequired: string[];
  professional?: boolean;
  lessons?: { required: boolean; total: number; completed: number; satisfied: boolean };
  finalAssessment?: { required: boolean; passed: boolean };
};

const QUAL_LABEL: Record<string, { text: string; tone: string }> = {
  QUALIFIED: { text: "مؤهَّل — استوفيت جميع المتطلبات وتم تأهيلك تلقائيًا", tone: "border-emerald-300 bg-emerald-50 text-emerald-800" },
  IN_PROGRESS: { text: "قيد التقدّم", tone: "border-sky-200 bg-sky-50 text-sky-800" },
  NOT_STARTED: { text: "لم تبدأ متطلبات التأهيل بعد", tone: "border-border bg-muted/40 text-muted-foreground" },
  REVISION_REQUIRED: { text: "مهام تحتاج إلى تعديل", tone: "border-amber-300 bg-amber-50 text-amber-900" },
  MANUAL_REVIEW_REQUIRED: { text: "بانتظار مراجعة بشرية", tone: "border-amber-300 bg-amber-50 text-amber-900" },
  REVOKED: { text: "تم إلغاء التسجيل في الكورس", tone: "border-red-200 bg-red-50 text-red-800" },
  NOT_QUALIFIED: { text: "غير مؤهَّل حالياً", tone: "border-red-200 bg-red-50 text-red-800" },
};

/** Course-level practical qualification status, shown to the enrolled student. */
function QualificationStatusCard({ courseId, refreshKey }: { courseId: string; refreshKey: string }) {
  const [q, setQ] = useState<StudentQualification | null>(null);
  useEffect(() => {
    void studentFetchJson<{ data: StudentQualification }>(`/student/courses/${courseId}/qualification`)
      .then((r) => setQ(r.data))
      .catch(() => setQ(null));
  }, [courseId, refreshKey]);
  if (!q || !q.enabled || q.status === "NOT_CONFIGURED") return null;
  const label = QUAL_LABEL[q.status] ?? { text: q.status, tone: "border-border bg-muted/40" };
  const required = q.tasks.filter((t) => t.required);
  return (
    <div className={cn("rounded-2xl border p-3 text-xs", label.tone)} aria-label="حالة التأهيل العملي">
      <p className="font-bold">التأهيل العملي في هذا الكورس: {label.text}</p>
      {required.length ? (
        <p className="mt-1">
          المهام الإلزامية المجتازة: {required.filter((t) => t.passed).length} من {required.length}
          {q.failedRequired.length ? ` · تحتاج تعديلاً: ${q.failedRequired.join("، ")}` : ""}
          {q.missingRequired.length ? ` · لم تُسلَّم بعد: ${q.missingRequired.join("، ")}` : ""}
        </p>
      ) : null}
      {q.lessons?.required ? <p className="mt-1">الدروس المطلوبة المكتملة: {q.lessons.completed} من {q.lessons.total}</p> : null}
      {q.finalAssessment?.required ? (
        <p className="mt-1">
          الاختبار النهائي: {q.finalAssessment.passed ? "ناجح" : q.professional ? "لم يُجتز بعد — يُفتح بعد إكمال الدروس والمهام الإلزامية" : "لم يُجتز بعد"}
        </p>
      ) : null}
      <p className="mt-1 opacity-80">التأهيل يعكس متطلبات الكورس المُعدّة فقط، ولا يُصدر شهادة تلقائياً ولا يُعد ضماناً مهنياً.</p>
    </div>
  );
}

export function LearningTrackingNotice() {
  return (
    <p className="rounded-xl border border-border bg-muted/30 p-2.5 text-[0.6875rem] leading-relaxed text-muted-foreground">
      ملاحظة الخصوصية: نسجّل نشاطك التعليمي داخل المنصة فقط (تشغيل الفيديو وإيقافه والتنقل فيه، فتح الدروس، التسليمات) لمتابعة تقدّمك.
      لا نستخدم الكاميرا أو الميكروفون أو تسجيل الشاشة، ولا نتتبع تصفحك خارج المنصة. تقييم المهام العملية يتم بمساعدة الذكاء الاصطناعي وفق معايير منشورة،
      ويمكن أن يخضع لمراجعة بشرية.
    </p>
  );
}

export function LessonPracticalAssignments({ lessonId, courseId }: { lessonId: string; courseId?: string }) {
  const [items, setItems] = useState<Assignment[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await studentFetchJson<{ data: { items: Assignment[] } }>(`/student/lessons/${lessonId}/practical-assignments`);
      setItems(r.data.items);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "تعذّر تحميل المهام العملية.");
    }
  }, [lessonId]);

  useEffect(() => {
    setItems(null);
    void load();
  }, [load]);

  // Poll while any attempt is being evaluated.
  const anyInFlight = items?.some((a) => a.attempts.some((t) => IN_FLIGHT.has(t.status)));
  useEffect(() => {
    if (!anyInFlight) return;
    const t = setInterval(() => void load(), 4000);
    return () => clearInterval(t);
  }, [anyInFlight, load]);

  if (error) return <p className="rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-xs text-destructive">{error}</p>;
  if (items === null) return <div className="h-24 animate-pulse rounded-2xl bg-muted/40" aria-label="جارٍ التحميل" />;
  if (items.length === 0) return null;

  const refreshKey = items.map((a) => `${a.id}:${a.passed}:${a.attempts.length}:${a.attempts[0]?.status ?? ""}`).join("|");
  return (
    <section className="space-y-3" aria-label="المهام العملية">
      {courseId ? <QualificationStatusCard courseId={courseId} refreshKey={refreshKey} /> : null}
      {items.map((a) => (
        <AssignmentCard key={a.id} a={a} onChanged={load} />
      ))}
    </section>
  );
}

function AssignmentCard({ a, onChanged }: { a: Assignment; onChanged: () => Promise<void> }) {
  const latest = a.attempts[0];
  const inFlight = latest && IN_FLIGHT.has(latest.status);
  const evaluationAvailable = a.evaluationAvailable !== false;
  const canSubmit =
    evaluationAvailable && !a.passed && !inFlight && (a.maxAttempts == null || a.attemptsUsed < a.maxAttempts);
  const [file, setFile] = useState<File | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "error" | "info"; text: string } | null>(null);
  const [showUpload, setShowUpload] = useState(!latest);
  const inputRef = useRef<HTMLInputElement>(null);

  const ext = file?.name.toLowerCase().split(".").pop() ?? "";
  const fileError = file
    ? !a.allowedFormats.includes(ext)
      ? `صيغة غير مدعومة. المسموح: ${a.allowedFormats.join("، ").toUpperCase()}`
      : file.size > a.maxFileBytes
        ? `الملف أكبر من الحد المسموح (${fmtSize(a.maxFileBytes)}).`
        : null
    : null;

  async function submit() {
    if (!file && !text.trim()) return;
    setBusy(true);
    setMsg(null);
    try {
      const body: Record<string, string> = {};
      if (file) {
        body.fileName = file.name;
        body.dataUrl = await readAsDataUrl(file);
      }
      if (a.allowTextResponse && text.trim()) body.textResponse = text.trim();
      const r = await studentFetchJson<{ data: { duplicate: boolean; requeued: boolean } }>(`/student/practical-assignments/${a.id}/submissions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (r.data.duplicate && !r.data.requeued) setMsg({ kind: "info", text: "هذا الحل مطابق لمحاولتك السابقة، لذلك لم تُحتسب محاولة جديدة. عدّل الحل ثم أعد رفعه." });
      setFile(null);
      setText("");
      setShowUpload(false);
      await onChanged();
    } catch (e) {
      setMsg({ kind: "error", text: e instanceof StudentApiError || e instanceof Error ? e.message : "تعذّر رفع الحل." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <article className="rounded-2xl border border-primary/25 bg-primary/[0.04] p-4 shadow-sm ring-1 ring-primary/15">
      <header className="flex items-start gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
          <FileText className="h-5 w-5" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-bold text-heading">{a.title}</h3>
            <span className="rounded-full bg-background px-2 py-0.5 text-[0.6875rem] font-semibold text-muted-foreground ring-1 ring-border">
              {a.isRequired ? "مهمة إلزامية" : "مهمة اختيارية"}
            </span>
            {a.passed ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[0.6875rem] font-bold text-emerald-700 ring-1 ring-emerald-200">
                <CheckCircle2 className="h-3.5 w-3.5" /> اجتزت التاسك
              </span>
            ) : null}
          </div>
          <p className="mt-1 text-[0.6875rem] text-muted-foreground">
            النجاح عند درجة أعلى من {a.passThreshold} من 100
            {a.maxAttempts ? ` · المحاولات: ${a.attemptsUsed} من ${a.maxAttempts}` : ""}
          </p>
        </div>
      </header>

      {a.instructions ? (
        <div className="mt-3 whitespace-pre-wrap rounded-xl border border-border/60 bg-background/70 p-3 text-xs leading-relaxed text-heading/85">{a.instructions}</div>
      ) : null}

      {a.files.length ? (
        <div className="mt-3 flex flex-wrap gap-2">
          {a.files.map((f) => (
            <a
              key={f.id}
              href={`/api/v1/student/practical-assignments/${a.id}/files/${f.id}`}
              className="inline-flex items-center gap-1.5 rounded-lg border border-primary/30 bg-background px-3 py-1.5 text-xs font-semibold text-primary hover:bg-primary/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Download className="h-3.5 w-3.5" /> تحميل التاسك
              <span className="font-normal text-muted-foreground">({f.fileName})</span>
            </a>
          ))}
        </div>
      ) : null}

      {a.criteria.length ? (
        <details className="mt-3 rounded-xl border border-border/60 bg-background/60 px-3 py-2 text-xs">
          <summary className="cursor-pointer font-semibold text-heading">معايير التقييم (من 100)</summary>
          <ul className="mt-2 space-y-1">
            {a.criteria.map((c) => (
              <li key={c.key} className="flex justify-between gap-3">
                <span className="text-heading/85">{c.title}</span>
                <span className="shrink-0 font-semibold tabular-nums">{c.maxPoints}</span>
              </li>
            ))}
          </ul>
        </details>
      ) : null}

      {latest ? <AttemptResult attempt={latest} passThreshold={a.passThreshold} /> : null}

      {!evaluationAvailable && !a.passed ? (
        <p role="status" className="mt-4 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900">
          التقييم الآلي لهذه المهمة غير متاح حاليًا. سيُتاح رفع الحل وتقييمه فور تفعيله، ولن تُحتسب أي محاولة قبل ذلك.
        </p>
      ) : null}

      {canSubmit && (showUpload || !latest) ? (
        <div className="mt-4 space-y-2 rounded-xl border border-dashed border-primary/40 bg-background/80 p-3">
          <p className="text-xs font-bold text-heading">{latest ? "إعادة رفع الحل" : "رفع الحل"}</p>
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              const f = e.dataTransfer.files?.[0];
              if (f) setFile(f);
            }}
            className="flex w-full flex-col items-center gap-1 rounded-lg border border-border/70 bg-muted/30 px-3 py-4 text-center text-xs text-muted-foreground hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Upload className="h-5 w-5 text-primary" />
            {file ? (
              <span className="font-semibold text-heading">
                {file.name} <span className="font-normal text-muted-foreground">({fmtSize(file.size)})</span>
              </span>
            ) : (
              <span>اسحب ملف الحل هنا أو اضغط للاختيار</span>
            )}
            <span className="text-[0.6875rem]">
              الصيغ: {a.allowedFormats.join("، ").toUpperCase()} · الحد الأقصى {fmtSize(a.maxFileBytes)}
            </span>
          </button>
          <input
            ref={inputRef}
            type="file"
            className="sr-only"
            accept={a.allowedFormats.map((f) => ACCEPT[f]).join(",")}
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            aria-label="اختيار ملف الحل"
          />
          {a.allowTextResponse ? (
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              rows={4}
              placeholder="أو اكتب حلك هنا (اختياري)"
              className="w-full rounded-lg border border-border bg-background p-2 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
          ) : null}
          {fileError ? <p className="text-[0.6875rem] text-destructive">{fileError}</p> : null}
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" onClick={() => void submit()} disabled={busy || (!file && !text.trim()) || !!fileError}>
              {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
              {a.aiEnabled ? "تقييم الحل بالذكاء الاصطناعي" : "إرسال الحل للمراجعة"}
            </Button>
            {latest ? (
              <Button size="sm" variant="ghost" onClick={() => setShowUpload(false)} disabled={busy}>
                إلغاء
              </Button>
            ) : null}
          </div>
          <p className="text-[0.6875rem] leading-relaxed text-muted-foreground">
            يُرسل نص حلك فقط (دون اسمك أو بريدك) إلى خدمة ذكاء اصطناعي خارجية لتقييمه وفق معايير المهمة. التقييم الآلي مساعد وقد يخضع لمراجعة بشرية.
          </p>
        </div>
      ) : null}

      {canSubmit && latest && !showUpload ? (
        <Button size="sm" variant="outline" className="mt-3" onClick={() => setShowUpload(true)}>
          <RotateCcw className="h-3.5 w-3.5" /> إعادة رفع الحل
        </Button>
      ) : null}

      {msg ? <p className={cn("mt-2 text-[0.6875rem]", msg.kind === "error" ? "text-destructive" : "text-amber-700")}>{msg.text}</p> : null}

      {a.attempts.length > 1 ? (
        <details className="mt-3 text-xs">
          <summary className="cursor-pointer font-semibold text-heading">المحاولات السابقة ({a.attempts.length - 1})</summary>
          <div className="mt-2 space-y-2">
            {a.attempts.slice(1).map((t) => (
              <AttemptResult key={t.id} attempt={t} passThreshold={a.passThreshold} compact />
            ))}
          </div>
        </details>
      ) : null}
    </article>
  );
}

function AttemptResult({ attempt: t, passThreshold, compact }: { attempt: Attempt; passThreshold: number; compact?: boolean }) {
  const [open, setOpen] = useState(!compact);
  const date = new Date(t.createdAt).toLocaleString("ar", { dateStyle: "medium", timeStyle: "short" });
  if (IN_FLIGHT.has(t.status)) {
    return (
      <div className="mt-4 flex items-center gap-2 rounded-xl border border-sky-200 bg-sky-50 p-3 text-xs text-sky-800" role="status" aria-live="polite">
        <Loader2 className="h-4 w-4 animate-spin" />
        <div>
          <p className="font-bold">جارٍ تقييم الحل</p>
          <p className="text-[0.6875rem]">المحاولة {t.attemptNo} · {t.status === "QUEUED" ? "في قائمة الانتظار" : "قيد التقييم"} — ستظهر النتيجة هنا تلقائيًا.</p>
        </div>
      </div>
    );
  }
  if (t.status === "PROCESSING_FAILED" || (t.status === "MANUAL_REVIEW_REQUIRED" && !t.evaluation)) {
    return (
      <div className="mt-4 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
        <div>
          <p className="font-bold">{t.status === "PROCESSING_FAILED" ? "تعذّر إكمال التقييم الآلي" : "الحل قيد المراجعة اليدوية"}</p>
          <p className="text-[0.6875rem]">المحاولة {t.attemptNo} · {date}. {t.status === "PROCESSING_FAILED" ? "هذا خلل تقني ولا يُحتسب رسوبًا. يمكنك إعادة رفع الحل لتقييمه من جديد." : "هذا ليس رسوبًا. سيراجع فريقنا الحل."}</p>
        </div>
      </div>
    );
  }
  if (t.status === "RESUBMISSION_REQUIRED") {
    return (
      <div className="mt-4 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
        <FileText className="mt-0.5 h-4 w-4 shrink-0" />
        <div>
          <p className="font-bold">تعذّر تقييم محتوى هذا الملف — ارفع ملفًا آخر</p>
          <p className="text-[0.6875rem]">المحاولة {t.attemptNo} · {date}. تأكد أن الملف يفتح ويحتوي نصًا مكتوبًا (وليس صورًا ممسوحة)، ثم أعد رفعه. لا تُحتسب هذه المحاولة رسوبًا ولا تنقص من محاولاتك.</p>
        </div>
      </div>
    );
  }
  const passed = t.status === "PASSED";
  const score = t.finalScore ?? t.evaluation?.totalScore ?? null;
  const ev = t.evaluation;
  return (
    <div className={cn("mt-4 rounded-xl border p-3", passed ? "border-emerald-200 bg-emerald-50/70" : "border-amber-200 bg-amber-50/70")}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {passed ? <CheckCircle2 className="h-5 w-5 text-emerald-600" /> : <XCircle className="h-5 w-5 text-amber-600" />}
          <div>
            <p className={cn("text-sm font-bold", passed ? "text-emerald-800" : "text-amber-800")}>
              {passed ? "اجتزت التاسك" : t.status === "MANUAL_REVIEW_REQUIRED" ? "بانتظار مراجعة المدرّب" : "يحتاج الحل إلى تعديل"}
            </p>
            <p className="text-[0.6875rem] text-muted-foreground">المحاولة {t.attemptNo} · {date}</p>
          </div>
        </div>
        {score != null ? (
          <div className="text-center" aria-label={`العلامة ${score} من 100`}>
            <p className={cn("text-2xl font-extrabold tabular-nums", passed ? "text-emerald-700" : "text-amber-700")}>
              {score}
              <span className="text-sm font-semibold text-muted-foreground">/100</span>
            </p>
            {!passed ? <p className="text-[0.625rem] text-muted-foreground">المطلوب أعلى من {passThreshold}</p> : null}
          </div>
        ) : null}
      </div>
      {ev?.isMock ? <p className="mt-2 rounded bg-amber-100 px-2 py-1 text-[0.6875rem] font-semibold text-amber-900">تقييم تجريبي (بيئة اختبار) — ليس تقييمًا حقيقيًا.</p> : null}
      {t.review ? (
        <p className="mt-2 rounded-lg bg-background/80 p-2 text-[0.6875rem] text-heading">
          <span className="font-bold">مراجعة المدرّب:</span> العلامة المعتمدة {t.review.newScore}/100 — {t.review.reason}
        </p>
      ) : null}
      {ev ? (
        <>
          {compact ? (
            <button type="button" onClick={() => setOpen((o) => !o)} className="mt-2 inline-flex items-center gap-1 text-[0.6875rem] font-semibold text-primary">
              تفاصيل العلامة <ChevronDown className={cn("h-3.5 w-3.5 transition", open && "rotate-180")} />
            </button>
          ) : null}
          {open ? <EvaluationDetails ev={ev} /> : null}
        </>
      ) : null}
    </div>
  );
}

function EvaluationDetails({ ev }: { ev: NonNullable<Attempt["evaluation"]> }) {
  const lost = ev.criteria.reduce((s, c) => s + c.lostPoints, 0);
  return (
    <div className="mt-3 space-y-3 text-xs">
      {ev.overallFeedback ? <p className="leading-relaxed text-heading/90">{ev.overallFeedback}</p> : null}
      <div>
        <p className="mb-1.5 font-bold text-heading">
          تفاصيل العلامة <span className="font-normal text-muted-foreground">(النقاط المخصومة: {lost})</span>
        </p>
        <ul className="space-y-2">
          {ev.criteria.map((c) => (
            <li key={c.key} className="rounded-lg border border-border/60 bg-background/80 p-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-heading">{c.title}</span>
                <span className="shrink-0 tabular-nums font-bold">
                  {c.earnedPoints}/{c.maxPoints}
                  {c.lostPoints > 0 ? <span className="ms-1 text-amber-700">(−{c.lostPoints})</span> : null}
                </span>
              </div>
              <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
                <div className="h-full rounded-full bg-primary" style={{ width: `${(c.earnedPoints / c.maxPoints) * 100}%` }} />
              </div>
              {c.feedback ? <p className="mt-1.5 leading-relaxed text-heading/80">{c.feedback}</p> : null}
              {c.lostPoints > 0 && c.lostPointsReason ? (
                <p className="mt-1 leading-relaxed text-amber-800">
                  <span className="font-semibold">سبب الخصم:</span> {c.lostPointsReason}
                </p>
              ) : null}
            </li>
          ))}
        </ul>
      </div>
      <List title="نقاط القوة" items={ev.strengths} tone="good" />
      <List title="الأخطاء والملاحظات" items={[...ev.issues, ...ev.missingRequirements.map((m) => `متطلب ناقص: ${m}`)]} tone="bad" />
      <List title="كيف تحسّن حلك" items={ev.improvementSuggestions} tone="tip" />
    </div>
  );
}

function List({ title, items, tone }: { title: string; items: string[]; tone: "good" | "bad" | "tip" }) {
  if (!items.length) return null;
  return (
    <div>
      <p className={cn("mb-1 font-bold", tone === "good" ? "text-emerald-800" : tone === "bad" ? "text-amber-800" : "text-primary")}>{title}</p>
      <ul className="list-disc space-y-1 ps-5 leading-relaxed text-heading/85">
        {items.map((s, i) => (
          <li key={i}>{s}</li>
        ))}
      </ul>
    </div>
  );
}
