"use client";

import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  CheckCircle2,
  Circle,
  Eye,
  FileText,
  Loader2,
  Lock,
  Plus,
  Sparkles,
  Trash2,
  Upload,
} from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";

import { SubmissionsReview } from "@/components/admin/learning/practical-submissions-review";
import { Button } from "@/components/ui/button";
import { adminFetchJson } from "@/lib/courses-client-api";
import {
  fileToDataUrl,
  practicalApi,
  type AdminAssignment,
  type PreviewResult,
  type RubricCriterion,
} from "@/lib/learning-intel-admin-api";
import { cn } from "@/lib/utils";

type Structure = { id: string; title: string; sections: { id: string; title: string; lessons: { id: string; title: string }[] }[] };

const STATUS: Record<AdminAssignment["status"], { label: string; cls: string }> = {
  DRAFT: { label: "مسودة", cls: "bg-slate-100 text-slate-700" },
  PUBLISHED: { label: "منشورة", cls: "bg-emerald-100 text-emerald-800" },
  ARCHIVED: { label: "مؤرشفة", cls: "bg-muted text-muted-foreground" },
};

const inputCls = "w-full rounded-lg border border-border bg-background px-2.5 py-1.5 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

export function PracticalCourseManager({ courseId, root }: { courseId: string; root: "/admin" | "/super-admin" }) {
  const [structure, setStructure] = useState<Structure | null>(null);
  const [items, setItems] = useState<AdminAssignment[] | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const editorRef = useRef<HTMLElement | null>(null);
  // On narrow screens the editor sits below the lesson list: bring it into view on selection.
  useEffect(() => {
    if (selected && editorRef.current && window.matchMedia("(max-width: 1279px)").matches) {
      editorRef.current.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, [selected]);
  const [error, setError] = useState<string | null>(null);

  // Deep link from the academic review workspace: ?assignment=<id>
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("assignment");
    if (id) setSelected(id);
  }, []);

  const reload = useCallback(async () => {
    try {
      const [s, l] = await Promise.all([
        adminFetchJson<{ data: { course: Structure } }>(`/admin/courses/${courseId}/structure`),
        practicalApi.list(courseId),
      ]);
      setStructure(s.data.course);
      setItems(l.items);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "تعذّر التحميل.");
    }
  }, [courseId]);
  useEffect(() => void reload(), [reload]);

  async function addFor(lessonId: string) {
    try {
      const a = await practicalApi.create(courseId, { lessonId, title: "مهمة عملية جديدة", instructions: "" });
      await reload();
      setSelected(a.id);
    } catch (e) {
      setError(e instanceof Error ? e.message : "تعذّر الإنشاء.");
    }
  }

  if (error && !structure) return <p className="rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">{error}</p>;
  if (!structure || !items) return <div className="h-96 animate-pulse rounded-2xl bg-muted/30" />;
  const sel = items.find((i) => i.id === selected) ?? null;

  return (
    <div className="space-y-5">
      <Link href={`${root}/practical-assignments`} className="inline-flex items-center gap-1 text-xs font-semibold text-muted-foreground hover:text-primary">
        <ArrowRight className="h-3.5 w-3.5" /> المهام العملية
      </Link>
      <header>
        <h1 className="text-xl font-extrabold text-heading">المهام العملية — {structure.title}</h1>
        <p className="mt-1 text-xs text-muted-foreground">أنشئ مهام عملية لكل درس، وأرفق الإجابة النموذجية الخاصة ومعايير التقييم، ثم انشرها بعد اكتمال الجاهزية.</p>
      </header>
      {error ? <p className="text-sm text-destructive">{error}</p> : null}

      <div className="grid gap-4 xl:grid-cols-[20rem_1fr]">
        <aside className="space-y-3">
          <QualificationPolicyCard courseId={courseId} canApprove={root === "/super-admin"} />
          <nav className="rounded-2xl border border-border bg-card p-2 shadow-sm" aria-label="دروس الكورس">
            {structure.sections.map((s) => (
              <div key={s.id} className="mb-2">
                <p className="px-2 py-1 text-[0.6875rem] font-bold text-muted-foreground">{s.title}</p>
                {s.lessons.map((l) => {
                  const list = items.filter((a) => a.lessonId === l.id);
                  return (
                    <div key={l.id} className="rounded-lg px-2 py-1.5 hover:bg-muted/30">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-xs font-semibold text-heading">{l.title}</span>
                        <button type="button" onClick={() => void addFor(l.id)} className="inline-flex shrink-0 items-center gap-0.5 rounded-full border border-primary/40 bg-primary/5 px-2 py-0.5 text-[0.6875rem] font-bold text-primary hover:bg-primary/15" aria-label={`إضافة مهمة لدرس ${l.title}`}>
                          <Plus className="h-3 w-3" /> مهمة
                        </button>
                      </div>
                      {list.map((a) => (
                        <button
                          key={a.id}
                          type="button"
                          onClick={() => setSelected(a.id)}
                          className={cn(
                            "mt-1 flex w-full items-center justify-between gap-2 rounded-md border px-2 py-1 text-start text-[0.6875rem]",
                            selected === a.id ? "border-primary bg-primary/5" : "border-border/60 bg-background hover:border-primary/40",
                          )}
                        >
                          <span className="flex min-w-0 items-center gap-1">
                            <FileText className="h-3 w-3 shrink-0 text-muted-foreground" />
                            <span className="truncate">{a.title}</span>
                          </span>
                          <span className={cn("shrink-0 rounded-full px-1.5 py-px font-semibold", STATUS[a.status].cls)}>{STATUS[a.status].label}</span>
                        </button>
                      ))}
                    </div>
                  );
                })}
              </div>
            ))}
          </nav>
        </aside>

        <section ref={editorRef} className="scroll-mt-20">
          {sel ? (
            <AssignmentEditor key={sel.id} a={sel} onSaved={reload} lessons={structure.sections.flatMap((s) => s.lessons)} />
          ) : (
            <div className="rounded-2xl border border-dashed border-border bg-card p-6 text-sm">
              <p className="flex items-center gap-2 font-bold text-heading">
                <Sparkles className="h-5 w-5 text-primary" /> إضافة مهمة عملية لدرس
              </p>
              <ol className="mt-3 list-decimal space-y-1.5 ps-5 text-xs text-muted-foreground">
                <li>اضغط زر «+ مهمة» بجانب الدرس في القائمة.</li>
                <li>اكتب عنوان المهمة وتعليماتها للطالب، وارفع ملف التاسك إن وُجد.</li>
                <li>ارفع الإجابة النموذجية (خاصة، لا تظهر للطالب) وحدد معايير التقييم بمجموع 100.</li>
                <li>اضغط «نشر المهمة» لتظهر للطلاب المسجّلين في الدرس.</li>
              </ol>
              {items.length ? <p className="mt-3 text-xs text-muted-foreground">أو اختر مهمة موجودة من القائمة لتعديلها.</p> : null}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

type PolicyVersionState = { professional: boolean; configurationIssues: string[]; approvedVersion: number | null; matchesApproved: boolean };
const POLICY_ISSUES: Record<string, string> = {
  NO_REQUIRED_LESSONS: "لا توجد دروس مطلوبة منشورة",
  LESSON_WITHOUT_AUTOMATIC_EVIDENCE: "درس مطلوب بلا فيديو معروف المدة وبلا اختبار آلي",
  NO_REQUIRED_TASKS: "لا توجد مهام عملية إلزامية منشورة",
  TASK_WITHOUT_AI_GRADING: "مهمة إلزامية بلا تقييم آلي",
  TASK_NOT_GRADABLE: "مهمة إلزامية بلا إجابة نموذجية أو معايير مجموعها 100",
  NO_AUTO_GRADED_FINAL: "لا يوجد اختبار نهائي يُصحَّح تلقائيًا",
  FINAL_REVEALS_ANSWERS: "الاختبار النهائي يعرض الإجابات بعد التسليم",
  THRESHOLD_TOO_LOW: "حد نجاح أقل من 80",
};

/** Freezing the requirements is a named, deliberate act: only an approved version can be granted to OrderzHouse. */
function PolicyApproval({ courseId, canApprove, refreshKey }: { courseId: string; canApprove: boolean; refreshKey: number }) {
  const [v, setV] = useState<PolicyVersionState | null>(null);
  const [note, setNote] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    if (canApprove) void adminFetchJson<{ data: PolicyVersionState }>(`/super-admin/courses/${courseId}/qualification-policy/version`).then((r) => setV(r.data)).catch(() => setV(null));
  }, [courseId, canApprove, refreshKey]);
  if (!v?.professional) return null;
  async function approve() {
    try {
      const r = await adminFetchJson<{ data: PolicyVersionState }>(`/super-admin/courses/${courseId}/qualification-policy/approve`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ note }) });
      setV(r.data);
      setNote("");
      setMsg(null);
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "تعذّر الاعتماد.");
    }
  }
  return (
    <div className="space-y-2 border-t border-border pt-2 text-xs">
      <p className="font-bold text-heading">{v.approvedVersion ? `الإصدار المعتمد: ${v.approvedVersion}` : "لا يوجد إصدار معتمد"}</p>
      {v.configurationIssues.length ? (
        <ul className="list-disc space-y-1 pe-1 ps-4 text-destructive">
          {v.configurationIssues.map((i) => (
            <li key={i}>{POLICY_ISSUES[i] ?? i}</li>
          ))}
        </ul>
      ) : v.matchesApproved ? (
        <p className="text-emerald-700">المتطلبات الحالية مطابقة للإصدار المعتمد.</p>
      ) : (
        <>
          <p className="text-muted-foreground">{v.approvedVersion ? "تغيّرت المتطلبات منذ آخر اعتماد. لن تُقبل طلبات ربط جديدة قبل اعتماد إصدار جديد، ويبقى المتدربون الحاليون على إصدارهم." : "اعتمد المتطلبات الحالية لتُقبل طلبات الربط من OrderzHouse."}</p>
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="سبب الاعتماد أو مرجعه" aria-label="سبب الاعتماد أو مرجعه" className={inputCls} />
          <Button size="sm" className="w-full" disabled={note.trim().length < 5} onClick={() => void approve()}>
            اعتماد الإصدار {(v.approvedVersion ?? 0) + 1}
          </Button>
        </>
      )}
      {msg ? <p className="text-destructive">{msg}</p> : null}
    </div>
  );
}

function QualificationPolicyCard({ courseId, canApprove }: { courseId: string; canApprove: boolean }) {
  const [saves, setSaves] = useState(0);
  const [p, setP] = useState({ enabled: false, requireAllRequiredTasks: true, requireLessonQuizzesPassed: false, requireFinalAssessment: false, requireAllRequiredLessons: false, professionalTrack: false, minLessonCoveragePercent: 90, retryCooldownHours: 24, minAverageScore: null as number | null });
  const [loaded, setLoaded] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    practicalApi.getPolicy(courseId).then((r) => {
      if (r) setP({ enabled: r.enabled, requireAllRequiredTasks: r.requireAllRequiredTasks, requireLessonQuizzesPassed: r.requireLessonQuizzesPassed, requireFinalAssessment: r.requireFinalAssessment, requireAllRequiredLessons: r.requireAllRequiredLessons, professionalTrack: r.professionalTrack, minLessonCoveragePercent: r.minLessonCoveragePercent, retryCooldownHours: r.retryCooldownHours, minAverageScore: r.minAverageScore });
      setLoaded(true);
    });
  }, [courseId]);
  async function save() {
    try {
      await practicalApi.putPolicy(courseId, p);
      setSaves((n) => n + 1);
      setMsg("تم الحفظ.");
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "تعذّر الحفظ.");
    }
  }
  // The professional track always requires these, so they show as on and cannot be switched off.
  const implied = new Set<keyof typeof p>(["requireAllRequiredLessons", "requireAllRequiredTasks", "requireFinalAssessment"]);
  const box = (k: keyof typeof p, label: string) => (
    <label className="flex items-center gap-2 text-xs">
      <input type="checkbox" checked={Boolean(p[k]) || (p.professionalTrack && implied.has(k))} disabled={p.professionalTrack && implied.has(k)} onChange={(e) => setP({ ...p, [k]: e.target.checked })} className="h-4 w-4 accent-[hsl(var(--primary))]" />
      {label}
    </label>
  );
  return (
    <div className="space-y-2 rounded-2xl border border-border bg-card p-3 shadow-sm">
      <p className="text-sm font-bold text-heading">متطلبات التأهيل العملي</p>
      {!loaded ? (
        <div className="h-20 animate-pulse rounded bg-muted/30" />
      ) : (
        <>
          {box("enabled", "تفعيل التأهيل لهذا الكورس")}
          {box("professionalTrack", "مسار مهني تلقائي بالكامل")}
          {p.professionalTrack ? (
            <p className="rounded-lg bg-amber-50 p-2 text-[0.625rem] leading-relaxed text-amber-900">
              يتطلب تسجيلًا نشطًا، وإكمال الدروس المطلوبة، واجتياز كل المهام الإلزامية بتقييم آلي حقيقي، ثم اختبارًا نهائيًا يُصحَّح تلقائيًا. يبقى الاختبار النهائي مقفلًا حتى تكتمل المتطلبات السابقة، ولا تُعتمد النتائج التجريبية أو القبول اليدوي.
            </p>
          ) : null}
          {box("requireAllRequiredLessons", "إكمال جميع الدروس المطلوبة")}
          {box("requireAllRequiredTasks", "اجتياز جميع المهام الإلزامية")}
          {box("requireLessonQuizzesPassed", "اجتياز اختبارات الدروس المفعّلة")}
          {box("requireFinalAssessment", "اجتياز التقييم النهائي")}
          {p.professionalTrack ? (
            <>
              <label className="flex items-center justify-between gap-2 text-xs">
                نسبة المشاهدة المطلوبة لكل درس (%)
                <input type="number" min={50} max={100} value={p.minLessonCoveragePercent} onChange={(e) => setP({ ...p, minLessonCoveragePercent: Number(e.target.value) })} className="w-20 rounded-lg border border-border bg-background px-2 py-1 text-xs" />
              </label>
              <label className="flex items-center justify-between gap-2 text-xs">
                الانتظار بعد نفاد المحاولات (ساعة)
                <input type="number" min={1} max={720} value={p.retryCooldownHours} onChange={(e) => setP({ ...p, retryCooldownHours: Number(e.target.value) })} className="w-20 rounded-lg border border-border bg-background px-2 py-1 text-xs" />
              </label>
            </>
          ) : null}
          <label className="flex items-center justify-between gap-2 text-xs">
            حد أدنى لمتوسط الدرجات
            <input type="number" min={0} max={100} value={p.minAverageScore ?? ""} onChange={(e) => setP({ ...p, minAverageScore: e.target.value === "" ? null : Number(e.target.value) })} className="w-20 rounded-lg border border-border bg-background px-2 py-1 text-xs" placeholder="—" />
          </label>
          <Button size="sm" variant="outline" className="w-full" onClick={() => void save()}>
            حفظ المتطلبات
          </Button>
          {msg ? <p className="text-[0.6875rem] text-muted-foreground">{msg}</p> : null}
          <PolicyApproval courseId={courseId} canApprove={canApprove} refreshKey={saves} />
          <p className="text-[0.625rem] leading-relaxed text-muted-foreground">التأهيل منفصل عن إكمال الدروس والشهادات، ولا يصدر شهادات تلقائيًا.</p>
        </>
      )}
    </div>
  );
}

type EditorTab = "settings" | "rubric" | "files" | "preview" | "submissions";

function AssignmentEditor({ a, onSaved, lessons }: { a: AdminAssignment; onSaved: () => Promise<void>; lessons: { id: string; title: string }[] }) {
  const [tab, setTab] = useState<EditorTab>("settings");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const run = async (fn: () => Promise<unknown>, okText: string) => {
    setBusy(true);
    setMsg(null);
    try {
      await fn();
      await onSaved();
      setMsg({ ok: true, text: okText });
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : "تعذّر التنفيذ." });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3 rounded-2xl border border-border bg-card p-4 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-heading">{a.title}</h2>
          <p className="text-[0.6875rem] text-muted-foreground">
            درس: {a.lessonTitle} · {a.submissionsCount} تسليم ·{" "}
            <span className={cn("rounded-full px-1.5 py-px font-semibold", STATUS[a.status].cls)}>{STATUS[a.status].label}</span>
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {a.readiness.items.some((i) => i.key === "academic_approval" && !i.ok) ? (
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() =>
                window.confirm("اعتماد هذه المهمة أكاديميًا؟ يؤكد هذا مراجعتك للتعليمات والإجابة النموذجية والمعايير. لن تُنشر حتى تضغط «نشر المهمة».") &&
                void run(() => practicalApi.approveAcademic(a.id), "تم الاعتماد الأكاديمي. المهمة ما زالت مسودة حتى تنشرها.")
              }
            >
              اعتماد أكاديمي
            </Button>
          ) : null}
          {a.status !== "PUBLISHED" ? (
            <Button size="sm" disabled={busy || !a.readiness.ready} onClick={() => void run(() => practicalApi.publish(a.id), "تم النشر. ستظهر المهمة للطلاب في صفحة الدرس.")}>
              نشر المهمة
            </Button>
          ) : (
            <>
              <Button size="sm" variant="outline" disabled={busy || !a.readiness.ready} onClick={() => void run(() => practicalApi.publish(a.id), "نُشرت نسخة جديدة؛ التقييمات السابقة لم تتغيّر.")}>
                نشر نسخة محدّثة
              </Button>
              <Button size="sm" variant="ghost" disabled={busy} onClick={() => void run(() => practicalApi.setStatus(a.id, "DRAFT"), "أُخفيت المهمة عن الطلاب.")}>
                إخفاء (مسودة)
              </Button>
            </>
          )}
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => window.confirm("أرشفة هذه المهمة؟ تبقى التسليمات السابقة محفوظة.") && void run(() => practicalApi.setStatus(a.id, "ARCHIVED"), "تمت الأرشفة.")}>
            أرشفة
          </Button>
        </div>
      </div>

      <ReadinessChecklist a={a} />
      {msg ? <p className={cn("text-xs", msg.ok ? "text-emerald-700" : "text-destructive")}>{msg.text}</p> : null}

      <div className="flex flex-wrap gap-1 border-b border-border" role="tablist">
        {(
          [
            ["settings", "الإعدادات والتعليمات"],
            ["rubric", "معايير التقييم"],
            ["files", "الملفات والإجابة النموذجية"],
            ["preview", "معاينة التقييم"],
            ["submissions", "التسليمات"],
          ] as const
        ).map(([k, l]) => (
          <button
            key={k}
            role="tab"
            aria-selected={tab === k}
            onClick={() => setTab(k)}
            className={cn("-mb-px border-b-2 px-3 py-2 text-xs font-bold", tab === k ? "border-primary text-primary" : "border-transparent text-muted-foreground hover:text-heading")}
          >
            {l}
          </button>
        ))}
      </div>

      {tab === "settings" ? <SettingsTab a={a} lessons={lessons} busy={busy} run={run} /> : null}
      {tab === "rubric" ? <RubricTab a={a} busy={busy} run={run} /> : null}
      {tab === "files" ? <FilesTab a={a} busy={busy} run={run} /> : null}
      {tab === "preview" ? <PreviewTab a={a} /> : null}
      {tab === "submissions" ? <SubmissionsReview assignmentId={a.id} /> : null}
    </div>
  );
}

function ReadinessChecklist({ a }: { a: AdminAssignment }) {
  return (
    <ul className="grid gap-1.5 rounded-xl bg-muted/30 p-3 sm:grid-cols-2" aria-label="قائمة الجاهزية">
      {a.readiness.items.filter((i) => !(i.key === "academic_approval" && i.ok)).map((i) => (
        <li key={i.key} className="flex items-start gap-1.5 text-xs">
          {i.ok ? <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" /> : <Circle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />}
          <span>
            <span className={cn("font-semibold", i.ok ? "text-heading" : "text-amber-800")}>{i.label}</span>
            {!i.ok && i.detail ? <span className="block text-[0.6875rem] text-muted-foreground">{i.detail}</span> : null}
          </span>
        </li>
      ))}
    </ul>
  );
}

type Run = (fn: () => Promise<unknown>, okText: string) => Promise<void>;

function SettingsTab({ a, lessons, busy, run }: { a: AdminAssignment; lessons: { id: string; title: string }[]; busy: boolean; run: Run }) {
  const [f, setF] = useState({
    title: a.title,
    lessonId: a.lessonId,
    instructions: a.instructions,
    isRequired: a.isRequired,
    aiEnabled: a.aiEnabled,
    passThreshold: a.passThreshold,
    allowedFormats: a.allowedFormats,
    maxFileMb: Math.round(a.maxFileBytes / 1024 / 1024),
    maxAttempts: a.maxAttempts,
    allowTextResponse: a.allowTextResponse,
    qualificationRelevant: a.qualificationRelevant,
    evaluatorNotes: a.evaluatorNotes ?? "",
  });
  const toggleFormat = (fmt: "pdf" | "docx" | "txt") =>
    setF({ ...f, allowedFormats: f.allowedFormats.includes(fmt) ? f.allowedFormats.filter((x) => x !== fmt) : [...f.allowedFormats, fmt] });
  const check = (k: "isRequired" | "aiEnabled" | "allowTextResponse" | "qualificationRelevant", label: string) => (
    <label className="flex items-center gap-2 text-xs">
      <input type="checkbox" checked={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.checked })} className="h-4 w-4" />
      {label}
    </label>
  );
  return (
    <form
      className="grid gap-3 md:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        void run(
          () =>
            practicalApi.update(a.id, {
              title: f.title,
              lessonId: f.lessonId,
              instructions: f.instructions,
              isRequired: f.isRequired,
              aiEnabled: f.aiEnabled,
              passThreshold: f.passThreshold,
              allowedFormats: f.allowedFormats,
              maxFileBytes: f.maxFileMb * 1024 * 1024,
              maxAttempts: f.maxAttempts,
              allowTextResponse: f.allowTextResponse,
              qualificationRelevant: f.qualificationRelevant,
              evaluatorNotes: f.evaluatorNotes || null,
            }),
          "تم حفظ الإعدادات.",
        );
      }}
    >
      <label className="space-y-1 text-xs font-semibold md:col-span-2">
        عنوان المهمة
        <input className={inputCls} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} required minLength={3} />
      </label>
      <label className="space-y-1 text-xs font-semibold md:col-span-2">
        تعليمات الطالب
        <textarea className={inputCls} rows={6} value={f.instructions} onChange={(e) => setF({ ...f, instructions: e.target.value })} placeholder="اشرح المطلوب بدقة: الموضوع، الطول، الجمهور، الكلمات المفتاحية، صيغة التسليم..." />
      </label>
      <label className="space-y-1 text-xs font-semibold">
        الدرس
        <select className={inputCls} value={f.lessonId} onChange={(e) => setF({ ...f, lessonId: e.target.value })}>
          {lessons.map((l) => (
            <option key={l.id} value={l.id}>
              {l.title}
            </option>
          ))}
        </select>
      </label>
      <label className="space-y-1 text-xs font-semibold">
        قاعدة النجاح: الدرجة أعلى من
        <input type="number" min={0} max={99} className={inputCls} value={f.passThreshold} onChange={(e) => setF({ ...f, passThreshold: Number(e.target.value) })} />
        <span className="block font-normal text-muted-foreground">مثال: 80 ⇐ 81 ناجح و80 يحتاج تعديل.</span>
      </label>
      <fieldset className="space-y-1 text-xs">
        <legend className="font-semibold">صيغ التسليم</legend>
        <div className="flex gap-3">
          {(["pdf", "docx", "txt"] as const).map((x) => (
            <label key={x} className="flex items-center gap-1">
              <input type="checkbox" checked={f.allowedFormats.includes(x)} onChange={() => toggleFormat(x)} /> {x.toUpperCase()}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="grid grid-cols-2 gap-2">
        <label className="space-y-1 text-xs font-semibold">
          الحجم الأقصى (م.ب)
          <input type="number" min={1} max={20} className={inputCls} value={f.maxFileMb} onChange={(e) => setF({ ...f, maxFileMb: Number(e.target.value) })} />
        </label>
        <label className="space-y-1 text-xs font-semibold">
          عدد المحاولات
          <input type="number" min={1} max={50} className={inputCls} value={f.maxAttempts ?? ""} placeholder="غير محدود" onChange={(e) => setF({ ...f, maxAttempts: e.target.value === "" ? null : Number(e.target.value) })} />
        </label>
      </div>
      <div className="space-y-1.5">
        {check("isRequired", "مهمة إلزامية")}
        {check("aiEnabled", "التقييم بالذكاء الاصطناعي")}
        {check("allowTextResponse", "السماح بكتابة الحل نصًا")}
        {check("qualificationRelevant", "تُحتسب في التأهيل")}
      </div>
      <label className="space-y-1 text-xs font-semibold">
        <span className="flex items-center gap-1">
          <Lock className="h-3 w-3" /> ملاحظات خاصة للمقيّم (لا تظهر للطالب)
        </span>
        <textarea className={inputCls} rows={3} value={f.evaluatorNotes} onChange={(e) => setF({ ...f, evaluatorNotes: e.target.value })} />
      </label>
      <div className="md:col-span-2">
        <Button size="sm" type="submit" disabled={busy}>
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null} حفظ الإعدادات
        </Button>
      </div>
    </form>
  );
}

function RubricTab({ a, busy, run }: { a: AdminAssignment; busy: boolean; run: Run }) {
  const [rows, setRows] = useState<RubricCriterion[]>(a.criteria);
  const [templates, setTemplates] = useState<Record<string, { label: string; criteria: RubricCriterion[] }>>({});
  useEffect(() => void practicalApi.templates().then(setTemplates).catch(() => {}), []);
  const total = rows.reduce((s, r) => s + (Number(r.maxPoints) || 0), 0);
  const keys = rows.map((r) => r.key);
  const dupKey = keys.find((k, i) => keys.indexOf(k) !== i);
  const set = (i: number, patch: Partial<RubricCriterion>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= rows.length) return;
    const n = [...rows];
    [n[i], n[j]] = [n[j], n[i]];
    setRows(n);
  };
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="font-semibold">بدء من قالب:</span>
        {Object.entries(templates).map(([k, t]) => (
          <button key={k} type="button" className="rounded-lg border border-border px-2 py-1 hover:bg-muted" onClick={() => setRows(t.criteria.map((c) => ({ ...c })))}>
            {t.label}
          </button>
        ))}
      </div>
      <ol className="space-y-2">
        {rows.map((r, i) => (
          <li key={i} className="grid gap-2 rounded-xl border border-border/70 bg-background p-3 md:grid-cols-[1fr_6rem_auto]">
            <div className="grid gap-2 sm:grid-cols-[10rem_1fr]">
              <input className={inputCls} dir="ltr" aria-label="معرّف المعيار" placeholder="key" value={r.key} onChange={(e) => set(i, { key: e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, "_") })} />
              <input className={inputCls} aria-label="عنوان المعيار" placeholder="عنوان المعيار" value={r.title} onChange={(e) => set(i, { title: e.target.value })} />
              <textarea className={cn(inputCls, "sm:col-span-2")} rows={2} placeholder="ما الذي يُقيَّم في هذا المعيار؟" value={r.description} onChange={(e) => set(i, { description: e.target.value })} />
              <textarea className={cn(inputCls, "sm:col-span-2")} rows={2} placeholder="ما الأداء المُرضي؟ (خاص بالمقيّم)" value={r.satisfactory} onChange={(e) => set(i, { satisfactory: e.target.value })} />
            </div>
            <label className="text-xs font-semibold">
              الدرجة
              <input type="number" min={1} max={100} className={inputCls} value={r.maxPoints} onChange={(e) => set(i, { maxPoints: Number(e.target.value) })} />
            </label>
            <div className="flex items-start gap-1 md:flex-col">
              <button type="button" aria-label="أعلى" onClick={() => move(i, -1)} className="rounded p-1 hover:bg-muted">
                <ArrowUp className="h-4 w-4" />
              </button>
              <button type="button" aria-label="أسفل" onClick={() => move(i, 1)} className="rounded p-1 hover:bg-muted">
                <ArrowDown className="h-4 w-4" />
              </button>
              <button type="button" aria-label="حذف المعيار" onClick={() => setRows(rows.filter((_, j) => j !== i))} className="rounded p-1 text-destructive hover:bg-destructive/10">
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          </li>
        ))}
      </ol>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button size="sm" variant="outline" type="button" onClick={() => setRows([...rows, { key: `criterion_${rows.length + 1}`, title: "", description: "", satisfactory: "", maxPoints: 10 }])}>
          <Plus className="h-3.5 w-3.5" /> إضافة معيار
        </Button>
        <p className={cn("text-sm font-bold tabular-nums", total === 100 ? "text-emerald-700" : "text-amber-700")} aria-live="polite">
          المجموع: {total} / 100
        </p>
      </div>
      {dupKey ? <p className="text-xs text-destructive">المعرّف «{dupKey}» مكرر.</p> : null}
      <Button size="sm" disabled={busy || !!dupKey || rows.some((r) => !r.key || r.title.trim().length < 2)} onClick={() => void run(() => practicalApi.rubric(a.id, rows), total === 100 ? "تم حفظ المعايير." : "حُفظت المسودة؛ يجب أن يكون المجموع 100 قبل النشر.")}>
        حفظ المعايير
      </Button>
      {a.status === "PUBLISHED" ? <p className="text-[0.6875rem] text-muted-foreground">تعديل المعايير لا يغيّر التقييمات السابقة؛ يُطبَّق بعد «نشر نسخة محدّثة».</p> : null}
    </div>
  );
}

function FilesTab({ a, busy, run }: { a: AdminAssignment; busy: boolean; run: Run }) {
  const [model, setModel] = useState(a.modelAnswerText ?? "");
  const upload = (kind: "STUDENT_TASK" | "MODEL_ANSWER") => (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    void run(async () => practicalApi.upload(a.id, kind, file.name, await fileToDataUrl(file)), kind === "MODEL_ANSWER" ? "تم رفع الإجابة النموذجية (خاصة)." : "تم رفع ملف التاسك.");
  };
  const list = (kind: "STUDENT_TASK" | "MODEL_ANSWER") =>
    a.resources
      .filter((r) => r.kind === kind)
      .map((r) => (
        <li key={r.id} className="flex items-center justify-between gap-2 rounded-lg border border-border/60 bg-background px-2 py-1.5 text-xs">
          <a href={practicalApi.fileUrl(a.id, r.id)} className="truncate font-semibold text-primary hover:underline">
            {r.fileName}
          </a>
          <span className="flex items-center gap-2 text-muted-foreground">
            {Math.max(1, Math.round(r.size / 1024))} ك.ب
            <button type="button" aria-label="إزالة الملف" disabled={busy} onClick={() => void run(() => practicalApi.removeFile(a.id, r.id), "أُزيل الملف.")} className="rounded p-0.5 text-destructive hover:bg-destructive/10">
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </span>
        </li>
      ));
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <div className="space-y-2">
        <p className="text-sm font-bold text-heading">ملف التاسك للطالب</p>
        <ul className="space-y-1">{list("STUDENT_TASK")}</ul>
        <label className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-dashed border-primary/50 px-3 py-2 text-xs font-semibold text-primary hover:bg-primary/5">
          <Upload className="h-3.5 w-3.5" /> رفع ملف (PDF / DOCX / TXT)
          <input type="file" accept=".pdf,.docx,.txt" className="sr-only" onChange={upload("STUDENT_TASK")} disabled={busy} />
        </label>
      </div>
      <div className="space-y-2 rounded-xl border border-amber-200 bg-amber-50/50 p-3">
        <p className="flex items-center gap-1 text-sm font-bold text-heading">
          <Lock className="h-4 w-4 text-amber-700" /> الإجابة النموذجية (خاصة — لا تُرسل للطالب أبدًا)
        </p>
        <textarea className={inputCls} rows={8} value={model} onChange={(e) => setModel(e.target.value)} placeholder="الصق الإجابة النموذجية المعتمدة هنا، أو ارفع ملفها أدناه. لا تُنشئ إجابات غير معتمدة." />
        <Button size="sm" variant="outline" disabled={busy} onClick={() => void run(() => practicalApi.update(a.id, { modelAnswerText: model || null }), "تم حفظ نص الإجابة النموذجية.")}>
          حفظ النص
        </Button>
        <ul className="space-y-1">{list("MODEL_ANSWER")}</ul>
        <label className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-dashed border-amber-500/60 px-3 py-2 text-xs font-semibold text-amber-800 hover:bg-amber-100/50">
          <Upload className="h-3.5 w-3.5" /> رفع ملف الإجابة النموذجية
          <input type="file" accept=".pdf,.docx,.txt" className="sr-only" onChange={upload("MODEL_ANSWER")} disabled={busy} />
        </label>
      </div>
    </div>
  );
}

function PreviewTab({ a }: { a: AdminAssignment }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [r, setR] = useState<PreviewResult | null>(null);
  const [err, setErr] = useState<string | null>(null);
  async function go() {
    setBusy(true);
    setErr(null);
    setR(null);
    try {
      setR(await practicalApi.preview(a.id, text));
    } catch (e) {
      setErr(e instanceof Error ? e.message : "تعذّرت المعاينة.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-3">
      <p className="text-xs text-muted-foreground">الصق حلًا تجريبيًا لترى كيف سيقيّمه النظام وفق الإعدادات الحالية (المسودة). لا تُحفظ المعاينة كتقييم طالب.</p>
      <textarea className={inputCls} rows={8} value={text} onChange={(e) => setText(e.target.value)} placeholder="حل تجريبي..." />
      <Button size="sm" disabled={busy || text.trim().length < 20} onClick={() => void go()}>
        {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Eye className="h-3.5 w-3.5" />} معاينة التقييم
      </Button>
      {err ? <p className="text-xs text-destructive">{err}</p> : null}
      {r ? (
        <div className="space-y-2 rounded-xl border border-border bg-background p-3 text-xs">
          {r.isMock ? <p className="rounded bg-amber-100 px-2 py-1 font-semibold text-amber-900">مزوّد اختبار (Mock) — ليست نتيجة ذكاء اصطناعي حقيقية.</p> : <p className="text-muted-foreground">النموذج: {r.model}</p>}
          <p className="text-lg font-extrabold">
            {r.totalScore}/100 — {r.passed ? "ناجح" : "يحتاج تعديل"} {r.needsManualReview ? "(يحتاج مراجعة يدوية)" : ""}
          </p>
          <ul className="space-y-1">
            {r.criteria.map((c) => (
              <li key={c.key}>
                <span className="font-semibold">{c.title}</span>: {c.earnedPoints}/{c.maxPoints}
                {c.lostPoints ? <span className="text-amber-800"> — {c.lostPointsReason}</span> : null}
              </li>
            ))}
          </ul>
          <p>{r.overallFeedback}</p>
        </div>
      ) : null}
    </div>
  );
}
