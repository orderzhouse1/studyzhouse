/**
 * Student Tracking Center PDF report (Arabic / RTL), built from live database data.
 * Reuses the certificate pipeline: pdfkit + arabic-reshaper + bidi-js + Noto Naskh Arabic.
 */
import PDFDocument from "pdfkit";

import { resolveCertificateArabicFontPath } from "./certificatePdf.service.js";
import * as tracking from "./studentTracking.service.js";

export const REPORT_TIMEZONE = "Asia/Amman";

const C = { navy: "#0B1F3A", orange: "#F97316", muted: "#5B6B7C", border: "#C9D2DC", zebra: "#F5F7FA", green: "#15803D", red: "#B91C1C" };
const PAGE = { margin: 40, width: 595.28, height: 841.89 };
const RIGHT = PAGE.width - PAGE.margin;
const CONTENT_W = PAGE.width - PAGE.margin * 2;
const BOTTOM = PAGE.height - PAGE.margin - 24;

export function fmtAmman(d: Date | string | null | undefined): string {
  if (!d) return "—";
  const date = typeof d === "string" ? new Date(d) : d;
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("en-GB", { timeZone: REPORT_TIMEZONE, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }).format(date);
}

export function fmtClock(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  const mm = String(m).padStart(h ? 2 : 1, "0");
  return `${h ? `${h}:` : ""}${mm}:${String(r).padStart(2, "0")}`;
}

export function fmtIntervals(list: { start: number; end: number }[], max = 6): string {
  if (!list.length) return "—";
  const parts = list.slice(0, max).map((i) => `${fmtClock(i.start)}-${fmtClock(i.end)}`);
  if (list.length > max) parts.push(`+${list.length - max}`);
  return parts.join("  ");
}

const QUAL_AR: Record<string, string> = {
  NOT_CONFIGURED: "لا توجد متطلبات تأهيل مُعدّة",
  NOT_STARTED: "لم يبدأ",
  IN_PROGRESS: "قيد التقدم",
  REVISION_REQUIRED: "يتطلب تعديلاً",
  MANUAL_REVIEW_REQUIRED: "بانتظار مراجعة يدوية",
  REQUIREMENTS_MET: "استوفى المتطلبات — بانتظار قرار الإدارة",
  QUALIFIED: "مؤهل",
  NOT_QUALIFIED: "غير مؤهل",
};
const TRACK_AR: Record<string, string> = {
  TRACKED: "مُتتبَّع",
  HISTORICAL_UNAVAILABLE: "بيانات تاريخية غير متاحة",
  NO_VIDEO: "بلا فيديو",
  NO_TELEMETRY: "لا توجد مشاهدة مسجّلة",
};
const SUB_AR: Record<string, string> = {
  UPLOADED: "مرفوع", QUEUED: "بالانتظار", EVALUATING: "قيد التقييم", PASSED: "ناجح",
  REVISION_REQUIRED: "يتطلب تعديلاً", PROCESSING_FAILED: "تعذّرت المعالجة", MANUAL_REVIEW_REQUIRED: "مراجعة يدوية",
};
const ADMIN_EVENT_AR: Record<string, string> = {
  ADMIN_LESSON_COMPLETED: "إكمال درس من الإدارة",
  ADMIN_LESSONS_BULK_COMPLETED: "إكمال جماعي للدروس من الإدارة",
  ADMIN_LESSON_COMPLETION_REVERTED: "إلغاء إكمال درس من الإدارة",
  PRACTICAL_REVIEWED: "مراجعة يدوية لمهمة عملية",
  QUALIFICATION_DECIDED: "قرار تأهيل",
};

type Col = { title: string; width: number; align?: "right" | "center" | "left"; ltr?: boolean };


const ARABIC_RE = /[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/;
const ARABIC_MARKS_RE = /[\u064B-\u0652\u0670]/g;
type Run = { text: string; ar: boolean; w: number };
type Align = "right" | "center" | "left";

/**
 * Minimal bidi layout for an RTL paragraph: Arabic runs are shaped by fontkit (rtla) in the
 * Arabic font; Latin/digit runs use Helvetica, which the Arabic font lacks. Runs are placed
 * right-to-left in logical order, each Latin run kept left-to-right internally.
 */
class RtlWriter {
  y = PAGE.margin;
  constructor(readonly doc: PDFKit.PDFDocument, readonly header: string) {}

  private measure(text: string, ar: boolean, size: number): number {
    this.doc.font(ar ? "ar" : "Helvetica").fontSize(size);
    return this.doc.widthOfString(text, ar ? ({ features: ["rtla"] } as PDFKit.Mixins.TextOptions) : {});
  }

  private lines(s: string, width: number, size: number): Run[][] {
    const words = (s || "").split(/\s+/).filter(Boolean);
    const space = this.measure(" ", false, size);
    const out: Run[][] = [];
    let line: Run[] = [];
    let lineW = 0;
    for (let word of words) {
      const ar = ARABIC_RE.test(word);
      let ww: number;
      try {
        ww = this.measure(word, ar, size);
      } catch {
        // fontkit can fail positioning some diacritic combinations; drop the marks for that word.
        word = word.replace(ARABIC_MARKS_RE, "");
        ww = this.measure(word, ar, size);
      }
      if (line.length && lineW + space + ww > width) {
        out.push(line);
        line = [];
        lineW = 0;
      }
      if (ww > width) ww = width; // over-long token: clipped visually rather than overflowing the cell
      const last = line[line.length - 1];
      if (last && last.ar === ar) {
        last.text += " " + word;
        last.w = this.measure(last.text, ar, size);
      } else line.push({ text: word, ar, w: ww });
      lineW = line.reduce((a, r) => a + r.w, 0) + space * (line.length - 1);
    }
    if (line.length) out.push(line);
    return out.length ? out : [[]];
  }

  lineHeight(size: number) {
    return size * 1.55;
  }

  height(s: string, width: number, size: number) {
    return this.lines(s, width, size).length * this.lineHeight(size);
  }

  draw(s: string, x: number, y: number, width: number, size: number, color: string, align: Align = "right"): number {
    const ls = this.lines(s, width, size);
    const space = this.measure(" ", false, size);
    ls.forEach((runs, i) => {
      const lw = runs.reduce((a, r) => a + r.w, 0) + space * Math.max(0, runs.length - 1);
      let right = align === "right" ? x + width : align === "center" ? x + (width + lw) / 2 : x + lw;
      const ly = y + i * this.lineHeight(size);
      for (const r of runs) {
        const left = right - r.w;
        this.doc.font(r.ar ? "ar" : "Helvetica").fontSize(size).fillColor(color);
        this.doc.text(r.text, left, ly + (r.ar ? 0 : size * 0.18), { lineBreak: false, width: r.w + 1, ...(r.ar ? { features: ["rtla"] } : {}) } as PDFKit.Mixins.TextOptions);
        right = left - space;
      }
    });
    return ls.length * this.lineHeight(size);
  }

  ensure(h: number) {
    if (this.y + h > BOTTOM) {
      this.doc.addPage();
      this.y = PAGE.margin;
      this.draw(this.header, PAGE.margin, this.y, CONTENT_W, 8, C.muted);
      this.y += 18;
    }
  }

  text(s: string, opts: { size?: number; color?: string; gap?: number } = {}) {
    const size = opts.size ?? 10;
    this.ensure(this.height(s, CONTENT_W, size) + 2);
    this.y += this.draw(s, PAGE.margin, this.y, CONTENT_W, size, opts.color ?? C.navy) + (opts.gap ?? 4);
  }

  heading(s: string) {
    this.ensure(34);
    this.y += 6;
    this.doc.rect(PAGE.margin, this.y, CONTENT_W, 22).fill(C.navy);
    this.draw(s, PAGE.margin + 8, this.y + 3, CONTENT_W - 16, 12, "#FFFFFF");
    this.y += 28;
  }

  kv(pairs: [string, string][]) {
    const colW = CONTENT_W / 2;
    for (let i = 0; i < pairs.length; i += 2) {
      const row = pairs.slice(i, i + 2);
      const h = Math.max(...row.map(([k, v]) => this.height(`${k}: ${v}`, colW - 6, 9)));
      this.ensure(h);
      row.forEach(([k, v], j) => this.draw(`${k}: ${v}`, RIGHT - colW * (j + 1), this.y, colW - 6, 9, C.navy));
      this.y += h + 1;
    }
    this.y += 2;
  }

  table(cols: Col[], rows: string[][]) {
    const pad = 3;
    const drawHeader = () => {
      this.ensure(20);
      let x = RIGHT;
      this.doc.rect(PAGE.margin, this.y, CONTENT_W, 18).fill(C.orange);
      for (const c of cols) {
        x -= c.width;
        this.draw(c.title, x + pad, this.y + 3, c.width - pad * 2, 8, "#FFFFFF", "center");
      }
      this.y += 18;
    };
    drawHeader();
    rows.forEach((r, idx) => {
      const h = Math.max(14, ...cols.map((c, i) => this.height(r[i] ?? "", c.width - pad * 2, 8))) + pad * 2;
      if (this.y + h > BOTTOM) {
        this.ensure(h + 40);
        drawHeader();
      }
      if (idx % 2 === 1) this.doc.rect(PAGE.margin, this.y, CONTENT_W, h).fill(C.zebra);
      let x = RIGHT;
      cols.forEach((c, i) => {
        x -= c.width;
        this.draw(r[i] ?? "", x + pad, this.y + pad, c.width - pad * 2, 8, C.navy, c.align ?? "right");
      });
      this.doc.moveTo(PAGE.margin, this.y + h).lineTo(RIGHT, this.y + h).strokeColor(C.border).lineWidth(0.5).stroke();
      this.y += h;
    });
    this.y += 6;
  }
}

export type TrackingReportInput = { studentId: string; courseId?: string | null; generatedBy: string };

export async function buildTrackingReportPdf(input: TrackingReportInput): Promise<{ buffer: Buffer; courses: number; lessons: number }> {
  const overview = await tracking.getStudentOverview(input.studentId);
  const courses = input.courseId ? overview.courses.filter((c) => c.course.id === input.courseId) : overview.courses;
  const details = [] as Awaited<ReturnType<typeof tracking.getStudentCourseDetail>>[];
  for (const c of courses) details.push(await tracking.getStudentCourseDetail(input.studentId, c.course.id));
  const adminEvents = await tracking.getStudentTimeline({
    studentId: input.studentId,
    courseId: input.courseId ?? undefined,
    types: Object.keys(ADMIN_EVENT_AR),
    limit: 200,
  });

  const generatedAt = new Date();
  const doc = new PDFDocument({ size: "A4", margin: PAGE.margin, bufferPages: true, info: { Title: "StudyzHouse learning report", Author: "StudyzHouse" } });
  doc.registerFont("ar", resolveCertificateArabicFontPath());
  doc.font("ar");
  const chunks: Buffer[] = [];
  doc.on("data", (b: Buffer) => chunks.push(b));
  const done = new Promise<void>((resolve, reject) => {
    doc.on("end", () => resolve());
    doc.on("error", reject);
  });

  const w = new RtlWriter(doc, `StudyzHouse — تقرير متابعة الطالب: ${overview.student.fullName}`);

  // Branded header
  doc.rect(0, 0, PAGE.width, 70).fill(C.navy);
  doc.rect(0, 70, PAGE.width, 4).fill(C.orange);
  doc.font("Helvetica-Bold").fontSize(20).fillColor("#FFFFFF").text("StudyzHouse", PAGE.margin, 24, { width: CONTENT_W, align: "left" });
  w.draw("تقرير متابعة تعلّم الطالب", PAGE.margin, 22, CONTENT_W, 15, "#FFFFFF");
  w.y = 88;

  w.heading("بيانات الطالب والتقرير");
  w.kv([
    ["الاسم", overview.student.fullName],
    ["البريد", overview.student.email],
    ["تاريخ إنشاء التقرير", `${fmtAmman(generatedAt)} ${REPORT_TIMEZONE}`],
    ["نطاق التقرير", input.courseId ? "كورس محدد" : "جميع الكورسات المسجّلة"],
    ["فترة التتبع", overview.telemetryEpoch ? `من ${fmtAmman(overview.telemetryEpoch)} حتى ${fmtAmman(generatedAt)}` : "غير محددة"],
    ["آخر نشاط مسجّل", fmtAmman(overview.totals.lastActivityAt)],
    ["كورسات مسجّلة", String(courses.length)],
    ["شهادات فعّالة", String(overview.totals.certificates)],
  ]);

  let lessonCount = 0;
  for (const [i, c] of courses.entries()) {
    const d = details[i];
    w.heading(`الكورس: ${c.course.title}`);
    w.kv([
      ["التقدّم الأكاديمي", `${Math.round(c.academicProgressPercent ?? 0)}%`],
      ["الدروس المكتملة", `${c.lessonsCompleted + c.lessonsAdminCompleted} / ${c.lessonsTotal} — منها إدارياً ${c.lessonsAdminCompleted}`],
      ["المشاهدة الفريدة المرصودة", fmtClock(c.uniqueCoveredSeconds)],
      ["نسبة التغطية للدروس المتتبَّعة", c.videoCoveragePercent == null ? "—" : `${c.videoCoveragePercent}%`],
      ["الاختبارات القصيرة", `${c.quizzes.passed} ناجح / ${c.quizzes.attempted} محاولة`],
      ["الاختبار النهائي", c.finalAssessment.passedAt ? `ناجح ${fmtAmman(c.finalAssessment.passedAt)}` : `${c.finalAssessment.attempts} محاولة`],
      ["المهام العملية", `${c.assignments.passed} ناجحة / ${c.assignments.submitted} مُسلَّمة`],
      ["حالة التأهيل", QUAL_AR[d.qualification.status] ?? d.qualification.status],
      ["الشهادة", c.certificate ? `${c.certificate.certificateNumber} — ${c.certificate.status === "ACTIVE" ? "فعّالة" : "ملغاة"}` : "لا توجد"],
      ["آخر نشاط", fmtAmman(c.lastActivityAt)],
    ]);

    w.text("الدروس ومقاطع الفيديو المرصودة — التوقيتات داخل الفيديو", { size: 10, color: C.orange });
    w.table(
      [
        { title: "الدرس", width: 120 },
        { title: "الحالة", width: 62 },
        { title: "المدة", width: 38, align: "center", ltr: true },
        { title: "التغطية", width: 40, align: "center", ltr: true },
        { title: "المقاطع المشاهدة", width: 95, align: "center", ltr: true },
        { title: "غير المشاهدة", width: 95, align: "center", ltr: true },
        { title: "الإكمال", width: 65 },
      ],
      d.lessons.map((l) => {
        lessonCount++;
        const comp = l.completion?.isCompleted ? (l.completion.adminCompleted ? `إداري${l.completion.adminCompletedBy ? ` — ${l.completion.adminCompletedBy}` : ""}` : "مكتمل") : "—";
        return [
          l.title,
          TRACK_AR[l.trackingState] ?? l.trackingState,
          l.durationSeconds ? fmtClock(l.durationSeconds) : "—",
          l.trackingState === "TRACKED" ? `${l.playback.coveragePercent}%` : "—",
          l.trackingState === "TRACKED" ? fmtIntervals(l.playback.covered) : "—",
          l.trackingState === "TRACKED" ? fmtIntervals(l.playback.unobserved) : "—",
          comp,
        ];
      }),
    );

    const quizRows = d.lessons.flatMap((l) => l.quizzes.map((q) => [l.title, q.score == null ? "—" : String(q.score), q.passed ? "ناجح" : ({ FAILED: "غير ناجح", SUBMITTED: "مُسلَّم", IN_PROGRESS: "قيد الحل", EXPIRED: "منتهي", CANCELLED: "ملغى", PASSED: "ناجح" } as Record<string, string>)[q.status] ?? String(q.status), fmtAmman(q.submittedAt)]));
    const unattempted = d.lessons.filter((l) => l.quizzes.length === 0).length;
    w.text(`نتائج الاختبارات القصيرة — دروس بلا محاولات: ${unattempted}`, { size: 10, color: C.orange });
    if (quizRows.length) w.table([{ title: "الدرس", width: 215 }, { title: "الدرجة", width: 60, align: "center", ltr: true }, { title: "النتيجة", width: 90 }, { title: "التاريخ", width: 150, align: "center", ltr: true }], quizRows);
    else w.text("لا توجد محاولات اختبار مسجّلة.", { size: 9, color: C.muted });

    const asgRows = d.lessons.flatMap((l) => l.assignments.map((a) => [a.title, String(a.attempts), a.best == null ? "—" : `${a.best}/100`, a.latest ? SUB_AR[a.latest.status] ?? a.latest.status : "لم يُسلَّم"]));
    w.text("المهام العملية", { size: 10, color: C.orange });
    if (asgRows.length) w.table([{ title: "المهمة", width: 235 }, { title: "المحاولات", width: 60, align: "center", ltr: true }, { title: "أفضل درجة", width: 80, align: "center", ltr: true }, { title: "آخر حالة", width: 140 }], asgRows);
    else w.text("لا توجد مهام عملية منشورة لهذا الكورس.", { size: 9, color: C.muted });

    const q = d.qualification;
    if (q.status !== "NOT_CONFIGURED") {
      w.text(`التأهيل: ${QUAL_AR[q.status] ?? q.status} — متطلبات ناقصة: ${q.missingRequired.length}، تتطلب تعديلاً: ${q.failedRequired.length}`, { size: 9 });
    }
  }

  w.heading("الإجراءات الإدارية ذات الصلة");
  if (adminEvents.items.length) {
    w.table(
      [{ title: "الإجراء", width: 200 }, { title: "التاريخ", width: 120, align: "center", ltr: true }, { title: "تفاصيل", width: 195 }],
      adminEvents.items.map((e) => [ADMIN_EVENT_AR[e.type] ?? e.type, fmtAmman(e.at), String((e.detail as { reason?: string; count?: number }).reason ?? (e.detail as { count?: number }).count ?? "")]),
    );
  } else w.text("لا توجد إجراءات إدارية مسجّلة.", { size: 9, color: C.muted });

  w.heading("حدود بيانات التتبع");
  for (const line of [
    "المشاهدة المرصودة تعني أن مشغّل الفيديو في المتصفح كان يعمل على هذه الأجزاء؛ وهي ليست دليلاً قاطعاً على انتباه الطالب.",
    "غياب بيانات المشاهدة لا يعني أن الطالب لم يشاهد المحتوى، مثلاً قبل بدء التتبع أو من تطبيقات قديمة أو عند حجب المتصفح للإرسال.",
    "الإكمال الإداري للدروس لا يُنشئ أي وقت مشاهدة.",
    "المقاطع غير المنطقية مثل القفزات المستحيلة تُستبعد من حساب التغطية.",
    `جميع الأوقات معروضة بتوقيت ${REPORT_TIMEZONE} ومخزّنة بالتوقيت العالمي UTC`,
  ]) w.text(`• ${line}`, { size: 9, color: C.muted, gap: 2 });

  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);
    doc.font("Helvetica").fontSize(8).fillColor(C.muted).text(`${i + 1} / ${range.count}`, PAGE.margin, PAGE.height - PAGE.margin - 12, { width: CONTENT_W, align: "center", lineBreak: false });
  }
  doc.end();
  await done;
  return { buffer: Buffer.concat(chunks), courses: courses.length, lessons: lessonCount };
}
