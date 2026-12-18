"use client";

import {
  AlertTriangle,
  ArrowRight,
  Award,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  Clock,
  Download,
  FileCheck2,
  Info,
  Loader2,
  PlayCircle,
  Printer,
  ShieldCheck,
} from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";

import { CoverageTimeline } from "@/components/admin/learning/coverage-timeline";
import { Button } from "@/components/ui/button";
import {
  fmtDateTime,
  fmtDuration,
  PLATFORM_TZ,
  trackingApi,
  type CourseDetail,
  type CourseOverview,
  type LessonDetail,
  type Qualification,
  type StudentOverview,
  type TimelineItem,
} from "@/lib/learning-intel-admin-api";
import { cn } from "@/lib/utils";

type Tab = "overview" | "course" | "timeline";

export const EVENT_LABELS: Record<string, string> = {
  LESSON_OPENED: "فتح الدرس",
  VIDEO_START: "بدء تشغيل الفيديو",
  VIDEO_PAUSE: "إيقاف مؤقت",
  VIDEO_RESUME: "استئناف التشغيل",
  VIDEO_SEEK: "تقديم/إرجاع",
  VIDEO_RATE_CHANGE: "تغيير سرعة التشغيل",
  VIDEO_BUFFERING: "تخزين مؤقت (بطء الشبكة)",
  VIDEO_ENDED: "انتهاء الفيديو",
  VIDEO_HEARTBEAT: "نبضة تشغيل",
  VISIBILITY_CHANGE: "تغيّر ظهور الصفحة",
  LESSON_EXIT: "مغادرة الدرس (مرصودة)",
  LESSON_COMPLETED: "إكمال الدرس (من الطالب)",
  ADMIN_LESSON_COMPLETED: "إكمال إداري للدرس",
  ADMIN_LESSONS_BULK_COMPLETED: "إكمال إداري جماعي للدروس",
  ADMIN_LESSON_COMPLETION_REVERTED: "إلغاء إكمال إداري",
  QUIZ_ATTEMPT: "محاولة اختبار درس",
  FINAL_ASSESSMENT_ATTEMPT: "محاولة التقييم النهائي",
  CERTIFICATE_ISSUED: "إصدار شهادة",
  CERTIFICATE_REVOKED: "إلغاء شهادة",
  ENROLLED: "التسجيل في الكورس",
  ASSIGNMENT_DOWNLOADED: "تحميل ملف التاسك",
  ASSIGNMENT_SUBMITTED: "رفع حل التاسك",
  AI_EVALUATION_REQUESTED: "طلب تقييم بالذكاء الاصطناعي",
  AI_EVALUATION_COMPLETED: "اكتمال التقييم الآلي",
  ASSIGNMENT_PASSED: "اجتياز التاسك",
  ASSIGNMENT_REVISION_REQUIRED: "التاسك يحتاج تعديل",
  ASSIGNMENT_MANUAL_REVIEW: "مراجعة يدوية للتاسك",
  QUALIFICATION_DECISION: "قرار تأهيل",
};

const SOURCE_LABELS: Record<TimelineItem["source"], { label: string; cls: string }> = {
  BROWSER: { label: "مرصود من المتصفح", cls: "bg-sky-50 text-sky-800 ring-sky-200" },
  SERVER: { label: "مسجّل على الخادم", cls: "bg-emerald-50 text-emerald-800 ring-emerald-200" },
  RECORD: { label: "سجل أكاديمي", cls: "bg-violet-50 text-violet-800 ring-violet-200" },
  ADMIN: { label: "إجراء إداري", cls: "bg-amber-50 text-amber-800 ring-amber-200" },
};

export const QUAL_LABELS: Record<string, { label: string; cls: string }> = {
  NOT_CONFIGURED: { label: "غير مُعدّ", cls: "bg-muted text-muted-foreground" },
  NOT_STARTED: { label: "لم يبدأ", cls: "bg-slate-100 text-slate-700" },
  IN_PROGRESS: { label: "قيد الإنجاز", cls: "bg-sky-100 text-sky-800" },
  REVISION_REQUIRED: { label: "يحتاج تعديل", cls: "bg-amber-100 text-amber-800" },
  REQUIREMENTS_MET: { label: "استوفى المتطلبات", cls: "bg-emerald-100 text-emerald-800" },
  QUALIFIED: { label: "مؤهَّل", cls: "bg-emerald-600 text-white" },
  MANUAL_REVIEW_REQUIRED: { label: "يحتاج مراجعة يدوية", cls: "bg-orange-100 text-orange-800" },
};

export function StudentTrackingWorkspace({ studentId, root }: { studentId: string; root: "/admin" | "/super-admin" }) {
  const [ov, setOv] = useState<StudentOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("overview");
  const [courseId, setCourseId] = useState<string | null>(null);

  useEffect(() => {
    trackingApi
      .overview(studentId)
      .then((o) => {
        setOv(o);
        setCourseId((c) => c ?? o.courses[0]?.course.id ?? null);
      })
      .catch((e) => setError(e instanceof Error ? e.message : "تعذّر تحميل بيانات الطالب."));
    void trackingApi.logAccess(studentId, "view").catch(() => {});
  }, [studentId]);

  if (error) return <p className="rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">{error}</p>;
  if (!ov)
    return (
      <div className="space-y-3" aria-busy>
        <div className="h-24 animate-pulse rounded-2xl bg-muted/40" />
        <div className="grid gap-3 sm:grid-cols-4">{Array.from({ length: 4 }).map((_, i) => <div key={i} className="h-20 animate-pulse rounded-xl bg-muted/30" />)}</div>
        <div className="h-64 animate-pulse rounded-2xl bg-muted/25" />
      </div>
    );

  const s = ov.student;
  const t = ov.totals;
  return (
    <div className="space-y-5 print:space-y-3">
      <Link href={`${root}/student-tracking`} className="inline-flex items-center gap-1 text-xs font-semibold text-muted-foreground hover:text-primary print:hidden">
        <ArrowRight className="h-3.5 w-3.5" /> مركز متابعة الطلاب
      </Link>

      <header className="flex flex-wrap items-start justify-between gap-4 rounded-2xl border border-border bg-card p-4 shadow-sm">
        <div className="min-w-0">
          <h1 className="text-xl font-extrabold text-heading">{s.fullName}</h1>
          <p className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
            <span dir="ltr">{s.email}</span>
            {s.phone ? <span dir="ltr">{s.phone}</span> : null}
            <span>الحساب: {s.status === "ACTIVE" ? "نشط" : s.status}</span>
            <span>التسجيل: {fmtDateTime(s.createdAt)}</span>
            <span>آخر نشاط تعليمي: {t.lastActivityAt ? fmtDateTime(t.lastActivityAt) : "غير مرصود"}</span>
          </p>
        </div>
        <p className="text-[0.6875rem] text-muted-foreground">
          المنطقة الزمنية للعرض: {PLATFORM_TZ} · التخزين بتوقيت UTC
        </p>
      </header>

      <TelemetryNotice epoch={ov.telemetryEpoch} />

      <section className="grid grid-cols-2 gap-3 lg:grid-cols-6" aria-label="ملخص">
        <Stat icon={BookOpen} label="الكورسات المسجّلة" value={t.enrolledCourses} hint={`${t.completedCourses} مكتمل · ${t.inProgressCourses} قيد التعلّم`} />
        <Stat icon={PlayCircle} label="وقت التشغيل المرصود" value={fmtDuration(t.observedPlaybackSeconds)} hint="يشمل الإعادة" />
        <Stat icon={Clock} label="محتوى فريد مُغطّى" value={fmtDuration(t.uniqueCoveredSeconds)} hint="بدون تكرار" />
        <Stat icon={CheckCircle2} label="اختبارات الدروس" value={`${t.quizzesPassed}/${t.quizzesAttempted}`} hint="ناجح / محاولات" />
        <Stat icon={FileCheck2} label="المهام العملية" value={`${t.assignmentsPassed}/${t.assignmentsSubmitted}`} hint="مجتازة / مُسلّمة" />
        <Stat icon={Award} label="الشهادات" value={t.certificates} />
      </section>

      <nav className="flex gap-1 rounded-xl border border-border bg-muted/30 p-1 print:hidden" role="tablist" aria-label="أقسام ملف الطالب">
        {(
          [
            ["overview", "الكورسات"],
            ["course", "تفاصيل الدروس والتأهيل"],
            ["timeline", "سجل النشاط"],
          ] as const
        ).map(([k, l]) => (
          <button
            key={k}
            role="tab"
            aria-selected={tab === k}
            onClick={() => setTab(k)}
            className={cn(
              "flex-1 rounded-lg px-3 py-2 text-xs font-bold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              tab === k ? "bg-card text-primary shadow-sm" : "text-muted-foreground hover:text-heading",
            )}
          >
            {l}
          </button>
        ))}
      </nav>

      {tab === "overview" ? (
        <CoursesOverview
          courses={ov.courses}
          onOpen={(id) => {
            setCourseId(id);
            setTab("course");
          }}
        />
      ) : null}
      {tab === "course" ? (
        ov.courses.length ? (
          <CourseDetailPanel studentId={studentId} courses={ov.courses} courseId={courseId} setCourseId={setCourseId} />
        ) : (
          <Empty text="الطالب غير مسجّل في أي كورس." />
        )
      ) : null}
      {tab === "timeline" ? <TimelinePanel studentId={studentId} courses={ov.courses} epoch={ov.telemetryEpoch} studentName={s.fullName} /> : null}
    </div>
  );
}

function TelemetryNotice({ epoch }: { epoch: string | null }) {
  return (
    <div className="flex gap-2 rounded-xl border border-sky-200 bg-sky-50/70 p-3 text-[0.6875rem] leading-relaxed text-sky-900">
      <Info className="mt-0.5 h-4 w-4 shrink-0" />
      <p>
        بيانات المشاهدة مرصودة من مشغّل الفيديو في متصفح الطالب، وتُظهر ما شُغِّل فعليًا من محتوى، لكنها ليست دليلًا على انتباه الطالب، وقد تكون ناقصة عند انقطاع الشبكة أو الإغلاق المفاجئ.
        {epoch ? ` بدأ الرصد بتاريخ ${fmtDateTime(epoch)}؛ النشاط السابق لهذا التاريخ غير متوفر ولا يُعدّ دليلًا على عدم المشاهدة.` : " النشاط السابق لتفعيل الرصد غير متوفر."}{" "}
        نسبة التقدّم الأكاديمي (الإكمال) منفصلة تمامًا عن تغطية الفيديو المرصودة.
      </p>
    </div>
  );
}

function Stat({ icon: Icon, label, value, hint }: { icon: React.ComponentType<{ className?: string }>; label: string; value: React.ReactNode; hint?: string }) {
  return (
    <div className="rounded-xl border border-border bg-card p-3 shadow-sm">
      <p className="flex items-center gap-1.5 text-[0.6875rem] font-semibold text-muted-foreground">
        <Icon className="h-3.5 w-3.5" /> {label}
      </p>
      <p className="mt-1 text-lg font-extrabold tabular-nums text-heading">{value}</p>
      {hint ? <p className="text-[0.625rem] text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

function Empty({ text }: { text: string }) {
  return <p className="rounded-2xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">{text}</p>;
}

function Bar({ value, cls }: { value: number | null; cls: string }) {
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted" aria-hidden>
      {value != null ? <div className={cn("h-full rounded-full", cls)} style={{ width: `${Math.min(100, value)}%` }} /> : null}
    </div>
  );
}

function CoursesOverview({ courses, onOpen }: { courses: CourseOverview[]; onOpen: (courseId: string) => void }) {
  if (!courses.length) return <Empty text="الطالب غير مسجّل في أي كورس." />;
  return (
    <div className="grid gap-3 lg:grid-cols-2">
      {courses.map((c) => {
        const q = QUAL_LABELS[c.qualification.status] ?? QUAL_LABELS.NOT_CONFIGURED;
        return (
          <article key={c.enrollmentId} className="rounded-2xl border border-border bg-card p-4 shadow-sm">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <h3 className="truncate text-sm font-bold text-heading">{c.course.title}</h3>
                <p className="text-[0.6875rem] text-muted-foreground">
                  التسجيل: {fmtDateTime(c.enrolledAt)} · آخر نشاط: {c.lastActivityAt ? fmtDateTime(c.lastActivityAt) : "غير مرصود"}
                </p>
              </div>
              <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-[0.6875rem] font-bold", q.cls)}>{q.label}</span>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-3 text-xs">
              <div>
                <p className="mb-1 flex justify-between text-muted-foreground">
                  <span>التقدّم الأكاديمي</span>
                  <span className="font-bold tabular-nums text-heading">{c.academicProgressPercent}%</span>
                </p>
                <Bar value={c.academicProgressPercent} cls="bg-primary" />
                <p className="mt-1 text-[0.625rem] text-muted-foreground">
                  {c.lessonsCompleted} درس أكمله الطالب{c.lessonsAdminCompleted ? ` · ${c.lessonsAdminCompleted} إكمال إداري` : ""} من {c.lessonsTotal}
                </p>
              </div>
              <div>
                <p className="mb-1 flex justify-between text-muted-foreground">
                  <span>تغطية الفيديو المرصودة</span>
                  <span className="font-bold tabular-nums text-heading">{c.videoCoveragePercent == null ? "لا بيانات" : `${c.videoCoveragePercent}%`}</span>
                </p>
                <Bar value={c.videoCoveragePercent} cls="bg-emerald-500" />
                <p className="mt-1 text-[0.625rem] text-muted-foreground">
                  {c.lessonsWithPlayback} درس بتشغيل مرصود · {c.lessonsOpened} درس مفتوح · {fmtDuration(c.observedPlaybackSeconds)} تشغيل
                </p>
              </div>
            </div>
            <dl className="mt-3 grid grid-cols-3 gap-2 rounded-xl bg-muted/30 p-2 text-center text-[0.6875rem]">
              <div>
                <dt className="text-muted-foreground">اختبارات الدروس</dt>
                <dd className="font-bold tabular-nums">{c.quizzes.passed}/{c.quizzes.attempted}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">المهام العملية</dt>
                <dd className="font-bold tabular-nums">{c.assignments.passed}/{c.assignments.submitted}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">التقييم النهائي</dt>
                <dd className="font-bold">{c.finalAssessment.passedAt ? "ناجح" : c.finalAssessment.attempts ? `${c.finalAssessment.attempts} محاولة` : "—"}</dd>
              </div>
            </dl>
            <div className="mt-3 flex items-center justify-between">
              <span className="text-[0.6875rem] text-muted-foreground">
                {c.certificate ? `شهادة ${c.certificate.status === "ACTIVE" ? "سارية" : "ملغاة"} · ${c.certificate.certificateNumber}` : "لا توجد شهادة"}
              </span>
              <Button size="sm" variant="outline" onClick={() => onOpen(c.course.id)}>
                تفاصيل الدروس
              </Button>
            </div>
          </article>
        );
      })}
    </div>
  );
}

const TRACK_STATE: Record<LessonDetail["trackingState"], { label: string; cls: string }> = {
  TRACKED: { label: "مرصود", cls: "bg-emerald-50 text-emerald-800 ring-emerald-200" },
  HISTORICAL_UNAVAILABLE: { label: "بيانات تاريخية غير متوفرة", cls: "bg-slate-100 text-slate-700 ring-slate-200" },
  NO_VIDEO: { label: "بلا فيديو", cls: "bg-muted text-muted-foreground ring-border" },
  NO_TELEMETRY: { label: "لا يوجد تشغيل مرصود", cls: "bg-amber-50 text-amber-800 ring-amber-200" },
};

function CourseDetailPanel({
  studentId,
  courses,
  courseId,
  setCourseId,
}: {
  studentId: string;
  courses: CourseOverview[];
  courseId: string | null;
  setCourseId: (id: string) => void;
}) {
  const [d, setD] = useState<CourseDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const load = useCallback(() => {
    if (!courseId) return;
    setD(null);
    trackingApi
      .courseDetail(studentId, courseId)
      .then((r) => (setD(r), setError(null)))
      .catch((e) => setError(e instanceof Error ? e.message : "تعذّر التحميل."));
  }, [studentId, courseId]);
  useEffect(load, [load]);

  return (
    <div className="space-y-4">
      <label className="flex flex-wrap items-center gap-2 text-xs font-semibold text-heading print:hidden">
        الكورس:
        <select
          value={courseId ?? ""}
          onChange={(e) => setCourseId(e.target.value)}
          className="h-9 min-w-[16rem] rounded-xl border border-border bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {courses.map((c) => (
            <option key={c.course.id} value={c.course.id}>
              {c.course.title}
            </option>
          ))}
        </select>
      </label>
      {error ? <p className="text-sm text-destructive">{error}</p> : null}
      {!d ? (
        <div className="h-64 animate-pulse rounded-2xl bg-muted/30" />
      ) : (
        <div className="grid gap-4 xl:grid-cols-[1fr_22rem]">
          <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[46rem] text-xs">
                <thead className="bg-muted/40 text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2 text-start font-semibold">الدرس</th>
                    <th className="px-3 py-2 text-start font-semibold">المدة</th>
                    <th className="px-3 py-2 text-start font-semibold">تغطية فريدة</th>
                    <th className="px-3 py-2 text-start font-semibold">تشغيل مرصود</th>
                    <th className="px-3 py-2 text-start font-semibold">الإكمال</th>
                    <th className="px-3 py-2 text-start font-semibold">اختبار/تاسك</th>
                    <th className="w-6" />
                  </tr>
                </thead>
                <tbody>
                  {d.lessons.map((l) => {
                    const st = TRACK_STATE[l.trackingState];
                    const isOpen = open === l.lessonId;
                    return (
                      <LessonRow key={l.lessonId} l={l} st={st} isOpen={isOpen} toggle={() => setOpen(isOpen ? null : l.lessonId)} />
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
          <QualificationPanel studentId={studentId} courseId={d.enrollment.course.id} q={d.qualification} onChanged={load} />
        </div>
      )}
    </div>
  );
}

function LessonRow({ l, st, isOpen, toggle }: { l: LessonDetail; st: { label: string; cls: string }; isOpen: boolean; toggle: () => void }) {
  const p = l.playback;
  return (
    <>
      <tr className="border-t border-border/60 align-top hover:bg-muted/20">
        <td className="px-3 py-2">
          <button type="button" onClick={toggle} className="text-start font-semibold text-heading hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-expanded={isOpen}>
            {l.title}
          </button>
          <div className="mt-0.5 flex flex-wrap gap-1">
            <span className={cn("rounded-full px-1.5 py-px text-[0.625rem] ring-1", st.cls)}>{st.label}</span>
            {p.suspiciousSegments ? (
              <span className="inline-flex items-center gap-0.5 rounded-full bg-orange-50 px-1.5 py-px text-[0.625rem] text-orange-800 ring-1 ring-orange-200">
                <AlertTriangle className="h-3 w-3" /> {p.suspiciousSegments} مقطع غير منطقي مستبعد
              </span>
            ) : null}
          </div>
        </td>
        <td className="px-3 py-2 tabular-nums">{fmtDuration(l.durationSeconds)}</td>
        <td className="px-3 py-2">
          <span className="font-bold tabular-nums">{l.trackingState === "TRACKED" ? `${p.coveragePercent}%` : "—"}</span>
          {l.trackingState === "TRACKED" ? <p className="text-[0.625rem] text-muted-foreground tabular-nums">{fmtDuration(p.uniqueCoveredSeconds)}</p> : null}
        </td>
        <td className="px-3 py-2 tabular-nums">
          {fmtDuration(p.observedPlaybackSeconds)}
          {p.replaySeconds ? <p className="text-[0.625rem] text-muted-foreground">إعادة {fmtDuration(p.replaySeconds)}</p> : null}
        </td>
        <td className="px-3 py-2">
          {l.completion?.isCompleted ? (
            l.completion.adminCompleted ? (
              <span className="text-amber-800" title={l.completion.adminCompletedBy ?? undefined}>
                إداري{l.completion.adminCompletedBy ? ` (${l.completion.adminCompletedBy})` : ""}
              </span>
            ) : (
              <span className="text-emerald-700">مكتمل</span>
            )
          ) : (
            <span className="text-muted-foreground">غير مكتمل</span>
          )}
        </td>
        <td className="px-3 py-2">
          {l.quizzes.length ? <p>اختبار: {l.quizzes.some((q) => q.passed) ? "ناجح" : `${l.quizzes.length} محاولة`}</p> : null}
          {l.assignments.map((a) => (
            <p key={a.id} className="truncate" title={a.title}>
              تاسك: {a.best != null ? `${a.best}/100` : a.attempts ? "قيد التقييم" : "لم يُسلَّم"}
            </p>
          ))}
          {!l.quizzes.length && !l.assignments.length ? <span className="text-muted-foreground">—</span> : null}
        </td>
        <td className="px-1 py-2">
          <button type="button" onClick={toggle} aria-label="عرض التفاصيل" className="rounded p-1 hover:bg-muted">
            <ChevronDown className={cn("h-4 w-4 text-muted-foreground transition", isOpen && "rotate-180")} />
          </button>
        </td>
      </tr>
      {isOpen ? (
        <tr className="bg-muted/10">
          <td colSpan={7} className="space-y-3 px-3 py-3">
            {l.trackingState === "HISTORICAL_UNAVAILABLE" ? (
              <p className="text-[0.6875rem] text-muted-foreground">اكتمل هذا الدرس قبل تفعيل رصد المشاهدة؛ لا تتوفر بيانات تشغيل ولا يمكن الحكم على المشاهدة.</p>
            ) : null}
            {l.completion?.adminCompleted && !p.uniqueCoveredSeconds ? (
              <p className="text-[0.6875rem] text-amber-800">أُكمل هذا الدرس إداريًا دون أي تشغيل مرصود للفيديو.</p>
            ) : null}
            <CoverageTimeline duration={l.durationSeconds ?? 0} covered={p.covered} unobserved={p.unobserved} replayed={p.replayed} />
            <dl className="grid grid-cols-2 gap-2 text-[0.6875rem] sm:grid-cols-4 lg:grid-cols-8">
              <Mini k="جلسات التشغيل" v={p.sessionsCount} />
              <Mini k="وقت تشغيل فعلي" v={fmtDuration(p.activePlaybackSeconds)} />
              <Mini k="تقديم للأمام" v={p.seeksForward} />
              <Mini k="رجوع للخلف" v={p.seeksBackward} />
              <Mini k="أعلى سرعة" v={p.maxPlaybackRate ? `${p.maxPlaybackRate}x` : "—"} />
              <Mini k="تشغيل والصفحة مخفية" v={fmtDuration(p.hiddenPlaybackSeconds)} />
              <Mini k="أول نشاط" v={fmtDateTime(p.firstActivityAt)} />
              <Mini k="آخر نشاط" v={fmtDateTime(p.lastActivityAt)} />
            </dl>
            {p.covered.length ? (
              <details className="text-[0.6875rem]">
                <summary className="cursor-pointer font-semibold">المقاطع الدقيقة ({p.covered.length} مُشاهَد · {p.unobserved.length} غير مرصود)</summary>
                <div className="mt-2 grid gap-2 sm:grid-cols-2" dir="ltr">
                  <IntervalList title="Observed" items={p.covered} cls="text-emerald-700" />
                  <IntervalList title="Unobserved" items={p.unobserved} cls="text-amber-700" />
                </div>
              </details>
            ) : null}
          </td>
        </tr>
      ) : null}
    </>
  );
}

function Mini({ k, v }: { k: string; v: React.ReactNode }) {
  return (
    <div className="rounded-lg bg-card p-2 ring-1 ring-border">
      <dt className="text-muted-foreground">{k}</dt>
      <dd className="font-bold tabular-nums text-heading">{v}</dd>
    </div>
  );
}

function IntervalList({ title, items, cls }: { title: string; items: { start: number; end: number }[]; cls: string }) {
  return (
    <div>
      <p className={cn("font-semibold", cls)}>{title}</p>
      <ul className="font-mono">
        {items.map((i, n) => (
          <li key={n}>
            {fmtDuration(i.start)} → {fmtDuration(i.end)} ({fmtDuration(i.end - i.start)})
          </li>
        ))}
      </ul>
    </div>
  );
}

function QualificationPanel({ studentId, courseId, q, onChanged }: { studentId: string; courseId: string; q: Qualification; onChanged: () => void }) {
  const [status, setStatus] = useState<"QUALIFIED" | "MANUAL_REVIEW_REQUIRED" | "REVISION_REQUIRED">("QUALIFIED");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const lbl = QUAL_LABELS[q.status] ?? QUAL_LABELS.NOT_CONFIGURED;
  async function decide() {
    setBusy(true);
    setMsg(null);
    try {
      await trackingApi.decide(studentId, courseId, { status, reason });
      setReason("");
      onChanged();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "تعذّر الحفظ.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <aside className="space-y-3 rounded-2xl border border-border bg-card p-4 shadow-sm">
      <div className="flex items-center justify-between">
        <h3 className="flex items-center gap-1.5 text-sm font-bold text-heading">
          <ShieldCheck className="h-4 w-4 text-primary" /> التأهيل العملي
        </h3>
        <span className={cn("rounded-full px-2 py-0.5 text-[0.6875rem] font-bold", lbl.cls)}>{lbl.label}</span>
      </div>
      {q.status === "NOT_CONFIGURED" ? (
        <p className="text-xs text-muted-foreground">لم تُضبط متطلبات التأهيل لهذا الكورس بعد. اضبطها من صفحة المهام العملية للكورس.</p>
      ) : (
        <>
          <ul className="space-y-1.5 text-xs">
            {q.tasks.map((t) => (
              <li key={t.assignmentId} className="flex items-start justify-between gap-2 rounded-lg bg-muted/30 px-2 py-1.5">
                <span className="min-w-0">
                  <span className="flex items-center gap-1 font-semibold text-heading">
                    {t.passed ? <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" /> : <span className="h-3.5 w-3.5 rounded-full border border-muted-foreground/50" />}
                    <span className="truncate">{t.title}</span>
                  </span>
                  <span className="text-[0.625rem] text-muted-foreground">
                    {t.isRequired ? "إلزامية" : "اختيارية"} · {t.attempts} محاولة
                  </span>
                </span>
                <span className="shrink-0 text-end text-[0.625rem] tabular-nums">
                  <span className="block font-bold">{t.bestScore ?? "—"}</span>
                  <span className="text-muted-foreground">آخر: {t.latestScore ?? "—"}</span>
                </span>
              </li>
            ))}
          </ul>
          {q.missingRequired.length ? <p className="text-[0.6875rem] text-amber-800">مهام إلزامية لم تُسلَّم: {q.missingRequired.join("، ")}</p> : null}
          {q.failedRequired.length ? <p className="text-[0.6875rem] text-amber-800">مهام إلزامية لم تُجتز بعد: {q.failedRequired.join("، ")}</p> : null}
          {q.policy?.requireLessonQuizzesPassed ? <p className="text-[0.6875rem]">اختبارات الدروس: {q.quizzes.passed}/{q.quizzes.total}</p> : null}
          {q.finalAssessment.required ? <p className="text-[0.6875rem]">التقييم النهائي: {q.finalAssessment.passed ? "ناجح" : "غير مكتمل"}</p> : null}
          {q.skillBreakdown.length ? (
            <div>
              <p className="mb-1 text-[0.6875rem] font-bold text-heading">المهارات العملية (أفضل محاولة)</p>
              {q.skillBreakdown.map((s) => (
                <div key={s.key} className="mb-1">
                  <p className="flex justify-between text-[0.625rem]">
                    <span>{s.title}</span>
                    <span className="tabular-nums">{s.percent}%</span>
                  </p>
                  <Bar value={s.percent} cls="bg-primary" />
                </div>
              ))}
            </div>
          ) : null}
          {q.latestDecision ? (
            <p className="rounded-lg bg-muted/30 p-2 text-[0.625rem] text-muted-foreground">
              آخر قرار: {QUAL_LABELS[q.latestDecision.status]?.label ?? q.latestDecision.status} — {q.latestDecision.reason} ({fmtDateTime(q.latestDecision.createdAt)})
            </p>
          ) : null}
          <div className="space-y-2 border-t border-border/60 pt-3 print:hidden">
            <p className="text-[0.6875rem] font-bold text-heading">قرار مُراجَع (يُسجَّل في سجل العمليات)</p>
            <select value={status} onChange={(e) => setStatus(e.target.value as typeof status)} className="h-9 w-full rounded-lg border border-border bg-background px-2 text-xs">
              <option value="QUALIFIED" disabled={q.derivedStatus !== "REQUIREMENTS_MET"}>
                اعتماد التأهيل {q.derivedStatus !== "REQUIREMENTS_MET" ? "(المتطلبات غير مستوفاة)" : ""}
              </option>
              <option value="MANUAL_REVIEW_REQUIRED">يحتاج مراجعة يدوية</option>
              <option value="REVISION_REQUIRED">يحتاج تعديل</option>
            </select>
            <textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={2} placeholder="سبب القرار (إلزامي)" className="w-full rounded-lg border border-border bg-background p-2 text-xs" />
            {msg ? <p className="text-[0.6875rem] text-destructive">{msg}</p> : null}
            <Button size="sm" className="w-full" disabled={busy || reason.trim().length < 5} onClick={() => void decide()}>
              {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null} حفظ القرار
            </Button>
            <p className="text-[0.625rem] text-muted-foreground">لا يصدر أي قرار تأهيل شهادة تلقائيًا.</p>
          </div>
        </>
      )}
    </aside>
  );
}

const FILTER_GROUPS: Record<string, string[]> = {
  "": [],
  video: ["VIDEO_START", "VIDEO_PAUSE", "VIDEO_RESUME", "VIDEO_SEEK", "VIDEO_RATE_CHANGE", "VIDEO_BUFFERING", "VIDEO_ENDED", "VISIBILITY_CHANGE", "LESSON_EXIT"],
  lessons: ["LESSON_OPENED", "LESSON_COMPLETED", "ADMIN_LESSON_COMPLETED"],
  quizzes: ["QUIZ_ATTEMPT", "FINAL_ASSESSMENT_ATTEMPT"],
  assignments: ["ASSIGNMENT_DOWNLOADED", "ASSIGNMENT_SUBMITTED", "AI_EVALUATION_REQUESTED", "AI_EVALUATION_COMPLETED", "ASSIGNMENT_PASSED", "ASSIGNMENT_REVISION_REQUIRED", "ASSIGNMENT_MANUAL_REVIEW"],
  admin: ["ADMIN_LESSON_COMPLETED", "ADMIN_LESSONS_BULK_COMPLETED", "ADMIN_LESSON_COMPLETION_REVERTED", "QUALIFICATION_DECISION", "ASSIGNMENT_MANUAL_REVIEW"],
  certificates: ["CERTIFICATE_ISSUED", "CERTIFICATE_REVOKED", "ENROLLED"],
};

function TimelinePanel({ studentId, courses, epoch, studentName }: { studentId: string; courses: CourseOverview[]; epoch: string | null; studentName: string }) {
  const [courseId, setCourseId] = useState("");
  const [group, setGroup] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [items, setItems] = useState<TimelineItem[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const titleById = useMemo(() => new Map(courses.map((c) => [c.course.id, c.course.title])), [courses]);

  const params = useCallback(
    (before?: string | null) => {
      const p = new URLSearchParams({ limit: "100" });
      if (courseId) p.set("courseId", courseId);
      if (FILTER_GROUPS[group]?.length) p.set("types", FILTER_GROUPS[group].join(","));
      if (from) p.set("from", new Date(`${from}T00:00:00`).toISOString());
      if (to) p.set("to", new Date(`${to}T23:59:59`).toISOString());
      if (before) p.set("before", before);
      return p;
    },
    [courseId, group, from, to],
  );

  useEffect(() => {
    setItems(null);
    setLoading(true);
    trackingApi
      .timeline(studentId, params())
      .then((r) => (setItems(r.items), setNext(r.nextBefore), setError(null)))
      .catch((e) => setError(e instanceof Error ? e.message : "تعذّر التحميل."))
      .finally(() => setLoading(false));
  }, [studentId, params]);

  async function more() {
    if (!next) return;
    setLoading(true);
    try {
      const r = await trackingApi.timeline(studentId, params(next));
      setItems((i) => [...(i ?? []), ...r.items]);
      setNext(r.nextBefore);
    } finally {
      setLoading(false);
    }
  }

  async function print() {
    await trackingApi.logAccess(studentId, "print", courseId || null).catch(() => {});
    window.print();
  }

  const exportParams = params();
  exportParams.delete("limit");
  return (
    <div className="space-y-3">
      <div className="grid gap-2 rounded-2xl border border-border bg-card p-3 shadow-sm sm:grid-cols-2 lg:grid-cols-[1fr_12rem_9rem_9rem_auto] print:hidden">
        <select value={courseId} onChange={(e) => setCourseId(e.target.value)} aria-label="الكورس" className="h-9 rounded-xl border border-border bg-background px-2 text-xs">
          <option value="">كل الكورسات</option>
          {courses.map((c) => (
            <option key={c.course.id} value={c.course.id}>
              {c.course.title}
            </option>
          ))}
        </select>
        <select value={group} onChange={(e) => setGroup(e.target.value)} aria-label="نوع النشاط" className="h-9 rounded-xl border border-border bg-background px-2 text-xs">
          <option value="">كل الأنشطة</option>
          <option value="video">تشغيل الفيديو</option>
          <option value="lessons">الدروس</option>
          <option value="quizzes">الاختبارات والتقييم النهائي</option>
          <option value="assignments">المهام العملية</option>
          <option value="admin">الإجراءات الإدارية</option>
          <option value="certificates">التسجيل والشهادات</option>
        </select>
        <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} aria-label="من تاريخ" className="h-9 rounded-xl border border-border bg-background px-2 text-xs" />
        <input type="date" value={to} onChange={(e) => setTo(e.target.value)} aria-label="إلى تاريخ" className="h-9 rounded-xl border border-border bg-background px-2 text-xs" />
        <div className="flex gap-2">
          <a href={trackingApi.csvUrl(studentId, exportParams)} className="inline-flex h-9 items-center gap-1 rounded-xl border border-border px-3 text-xs font-semibold hover:bg-muted">
            <Download className="h-3.5 w-3.5" /> CSV
          </a>
          <a href={trackingApi.pdfUrl(studentId, exportParams.get("courseId"))} className="inline-flex h-9 items-center gap-1 rounded-xl border border-border px-3 text-xs font-semibold hover:bg-muted">
            <Download className="h-3.5 w-3.5" /> PDF
          </a>
          <button type="button" onClick={() => void print()} className="inline-flex h-9 items-center gap-1 rounded-xl border border-border px-3 text-xs font-semibold hover:bg-muted">
            <Printer className="h-3.5 w-3.5" /> طباعة
          </button>
        </div>
      </div>

      <div className="hidden text-xs print:block">
        <p className="font-bold">تقرير النشاط التعليمي — {studentName}</p>
        <p>
          وقت الإنشاء: {fmtDateTime(new Date().toISOString())} ({PLATFORM_TZ}) · بداية الرصد: {epoch ? fmtDateTime(epoch) : "غير محددة"}
          {from || to ? ` · النطاق: ${from || "…"} — ${to || "…"}` : ""}
        </p>
        <p>بيانات التشغيل مرصودة من المتصفح وليست دليلًا على الانتباه؛ غياب البيانات لا يعني عدم المشاهدة.</p>
      </div>

      {error ? <p className="text-sm text-destructive">{error}</p> : null}
      <ol className="relative space-y-0 rounded-2xl border border-border bg-card p-2 shadow-sm">
        {items === null ? (
          <li className="h-40 animate-pulse rounded-xl bg-muted/30" />
        ) : items.length === 0 ? (
          <li className="p-8 text-center text-sm text-muted-foreground">لا يوجد نشاط ضمن هذه المرشحات.</li>
        ) : (
          items.map((i) => <TimelineRow key={i.id} i={i} courseTitle={i.courseId ? titleById.get(i.courseId) : undefined} />)
        )}
      </ol>
      {next ? (
        <div className="text-center print:hidden">
          <Button size="sm" variant="outline" onClick={() => void more()} disabled={loading}>
            {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null} تحميل المزيد
          </Button>
        </div>
      ) : null}
    </div>
  );
}

function TimelineRow({ i, courseTitle }: { i: TimelineItem; courseTitle?: string }) {
  const src = SOURCE_LABELS[i.source];
  const d = i.detail as Record<string, unknown>;
  const parts: string[] = [];
  if (i.type === "VIDEO_SEEK" && typeof d.prevPosition === "number" && typeof d.position === "number") parts.push(`${fmtDuration(d.prevPosition)} → ${fmtDuration(d.position)}`);
  else if (typeof d.position === "number") parts.push(`عند ${fmtDuration(d.position)}`);
  if (typeof d.rate === "number" && d.rate !== 1) parts.push(`سرعة ${d.rate}x`);
  if (d.visibility === "hidden") parts.push("الصفحة مخفية");
  if (typeof d.title === "string") parts.push(d.title);
  if (typeof d.score === "number") parts.push(`الدرجة ${d.score}`);
  if (typeof d.status === "string" && i.source === "RECORD") parts.push(String(d.status));
  if (typeof d.reason === "string") parts.push(`السبب: ${d.reason}`);
  if (d.isMock === true) parts.push("تقييم تجريبي");
  return (
    <li className="flex gap-3 border-b border-border/50 px-2 py-2 text-xs last:border-0">
      <time className="w-32 shrink-0 tabular-nums text-muted-foreground" dateTime={i.at}>
        {fmtDateTime(i.at)}
      </time>
      <div className="min-w-0 flex-1">
        <p className="font-semibold text-heading">
          {EVENT_LABELS[i.type] ?? i.type}
          <span className={cn("ms-2 rounded-full px-1.5 py-px text-[0.625rem] font-medium ring-1", src.cls)}>{src.label}</span>
        </p>
        <p className="truncate text-[0.6875rem] text-muted-foreground">{[courseTitle, ...parts].filter(Boolean).join(" · ")}</p>
      </div>
    </li>
  );
}
