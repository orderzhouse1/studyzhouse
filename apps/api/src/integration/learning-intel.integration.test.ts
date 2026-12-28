import { randomBytes } from "node:crypto";

import {
  CourseStatus,
  EnrollmentSource,
  EnrollmentStatus,
  LessonStatus,
  PricingType,
  UserRole,
  UserStatus,
} from "@prisma/client";
import { API_VERSION, apiBasePath } from "@studyhouse/shared";
import argon2 from "argon2";
import type { Express } from "express";
import JSZip from "jszip";
import PDFDocument from "pdfkit";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { applyIntegrationProcessEnv } from "../test/integrationEnv.js";

const hasTestDb = Boolean(process.env.TEST_DATABASE_URL);
const describeIntegration = hasTestDb ? describe : describe.skip;

const SECRET_MODEL_ANSWER = "SECRET-MODEL-ANSWER-" + "إجابة نموذجية مفصلة عن كتابة مقال سيو احترافي. ".repeat(4);
const SECRET_NOTES = "SECRET-EVALUATOR-NOTES";
const LONG = " هذا نص حل الطالب لمقال السيو، ويحتوي على مقدمة وعناوين وخاتمة.".repeat(3);

function txt(s: string) {
  return `data:text/plain;base64,${Buffer.from(s, "utf8").toString("base64")}`;
}
async function pdf(s: string): Promise<string> {
  const doc = new PDFDocument();
  const chunks: Buffer[] = [];
  doc.on("data", (c: Buffer) => chunks.push(c));
  const done = new Promise<void>((r) => doc.on("end", () => r()));
  doc.text(s);
  doc.end();
  await done;
  return `data:application/pdf;base64,${Buffer.concat(chunks).toString("base64")}`;
}
async function docx(s: string): Promise<string> {
  const zip = new JSZip();
  zip.file("[Content_Types].xml", `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`);
  zip.file("_rels/.rels", `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`);
  zip.file("word/document.xml", `<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>${s.replace(/[<&>]/g, "")}</w:t></w:r></w:p></w:body></w:document>`);
  const buf = await zip.generateAsync({ type: "nodebuffer" });
  return `data:application/vnd.openxmlformats-officedocument.wordprocessingml.document;base64,${buf.toString("base64")}`;
}

describeIntegration("Learning intelligence (TEST_DATABASE_URL, mock AI provider)", () => {
  let app: Express;
  let prisma: import("@prisma/client").PrismaClient;
  let base: string;
  let svc: typeof import("../services/practicalAssignment.service.js");
  const runId = `li${Date.now().toString(36)}${randomBytes(2).toString("hex")}`;
  const password = "LearnIntelTest123!";
  const emails = {
    student: `stu-${runId}@studyhouse-integration.test`,
    student2: `stu2-${runId}@studyhouse-integration.test`,
    outsider: `out-${runId}@studyhouse-integration.test`,
    admin: `adm-${runId}@studyhouse-integration.test`,
    superAdmin: `sa-${runId}@studyhouse-integration.test`,
  };
  const ids: Record<string, string> = {};
  let courseId: string;
  let lessonId: string;
  let lesson2Id: string;
  let assignmentId: string;
  let agents: Record<string, request.Agent>;

  async function login(email: string) {
    const agent = request.agent(app);
    const res = await agent.post(`${base}/auth/login`).set("Origin", "http://localhost:3000").send({ email, password });
    expect(res.status).toBe(200);
    return agent;
  }
  const O = "http://localhost:3000";

  async function drainQueue() {
    for (let i = 0; i < 20; i++) if ((await svc.runEvaluationBatch(5)) === 0) break;
  }

  beforeAll(async () => {
    applyIntegrationProcessEnv();
    process.env.PRACTICAL_AI_PROVIDER = "mock";
    process.env.QUALIFICATION_ALLOW_MOCK_EVIDENCE = "true";
    process.env.PRACTICAL_SUBMISSION_HOURLY_LIMIT = "100";
    process.env.PRIVATE_STORAGE_DIR = `${process.cwd()}/.test-private-${runId}`;
    process.env.UPLOAD_PROVIDER = "local";
    process.env.LEARNING_TELEMETRY_EPOCH = new Date(Date.now() - 3600_000).toISOString();
    const { resetEnvCache } = await import("../config/env.js");
    resetEnvCache();
    const { createApp } = await import("../app.js");
    prisma = (await import("../lib/prisma.js")).prisma;
    svc = await import("../services/practicalAssignment.service.js");
    app = createApp();
    base = apiBasePath(API_VERSION);
    const hash = await argon2.hash(password);
    for (const [k, email] of Object.entries(emails)) {
      const role = k === "admin" ? UserRole.ADMIN : k === "superAdmin" ? UserRole.SUPER_ADMIN : UserRole.STUDENT;
      const u = await prisma.user.create({ data: { email, fullName: `LI ${k}`, passwordHash: hash, role, status: UserStatus.ACTIVE } });
      ids[k] = u.id;
    }
    const course = await prisma.course.create({
      data: { title: `LI course ${runId}`, slug: `li-${runId}`, description: "QA", status: CourseStatus.PUBLISHED, pricingType: PricingType.FREE, createdById: ids.admin, publishedAt: new Date() },
    });
    courseId = course.id;
    lessonId = (await prisma.lesson.create({ data: { courseId, title: "Video 30m", status: LessonStatus.PUBLISHED, sortOrder: 0, youtubeVideoId: "vid30min001", durationSeconds: 1800 } })).id;
    lesson2Id = (await prisma.lesson.create({ data: { courseId, title: "Lesson 2", status: LessonStatus.PUBLISHED, sortOrder: 1, youtubeVideoId: "vid10min002", durationSeconds: 600 } })).id;
    for (const s of ["student", "student2"]) {
      await prisma.enrollment.create({ data: { studentId: ids[s], courseId, source: EnrollmentSource.FREE, status: EnrollmentStatus.ACTIVE } });
    }
    agents = {
      student: await login(emails.student),
      student2: await login(emails.student2),
      outsider: await login(emails.outsider),
      admin: await login(emails.admin),
      superAdmin: await login(emails.superAdmin),
    };
  }, 180_000);

  afterAll(async () => {
    if (!prisma) return;
    const userIds = Object.values(ids);
    await prisma.auditLog.deleteMany({ where: { actorId: { in: userIds } } });
    await prisma.qualificationDecision.deleteMany({ where: { courseId } });
    await prisma.practicalAssignment.deleteMany({ where: { courseId } });
    await prisma.learningEvent.deleteMany({ where: { studentId: { in: userIds } } });
    await prisma.lessonPlaybackSummary.deleteMany({ where: { courseId } });
    await prisma.lessonProgress.deleteMany({ where: { courseId } });
    await prisma.enrollment.deleteMany({ where: { courseId } });
    await prisma.course.delete({ where: { id: courseId } }).catch(() => {});
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    const fs = await import("node:fs/promises");
    await fs.rm(process.env.PRIVATE_STORAGE_DIR!, { recursive: true, force: true });
    await prisma.$disconnect();
  }, 120_000);

  /* ───────────── Telemetry ───────────── */

  const batch = (over: Record<string, unknown> = {}) => ({
    lessonId,
    sessionId: `sess_${runId}_a`,
    videoId: "vid30min001",
    playerDuration: 1800,
    events: [],
    segments: [],
    ...over,
  });

  it("rejects unauthenticated and non-student telemetry", async () => {
    expect((await request(app).post(`${base}/student/telemetry/playback`).set("Origin", O).send(batch())).status).toBe(401);
    expect((await agents.admin.post(`${base}/student/telemetry/playback`).set("Origin", O).send(batch())).status).toBe(403);
  });

  it("rejects non-enrolled student, forged video id and unpublished lesson", async () => {
    expect((await agents.outsider.post(`${base}/student/telemetry/playback`).set("Origin", O).send(batch({ sessionId: `sess_${runId}_x` }))).status).toBe(403);
    expect((await agents.student.post(`${base}/student/telemetry/playback`).set("Origin", O).send(batch({ videoId: "forgedvid00" }))).status).toBe(400);
    expect((await agents.student.post(`${base}/student/telemetry/playback`).set("Origin", O).send(batch({ lessonId: "nonexistent-lesson" }))).status).toBe(404);
  });

  it("30-minute example: 0–6 min, seek to 12, 12–18 min → 12 min unique, 40%", async () => {
    const t = Date.now();
    const res = await agents.student.post(`${base}/student/telemetry/playback`).set("Origin", O).send(
      batch({
        events: [
          { eventId: "e00000001", seq: 0, type: "VIDEO_START", position: 0, rate: 1, clientTs: t },
          { eventId: "e00000003", seq: 2, type: "VIDEO_SEEK", position: 720, prevPosition: 360, clientTs: t + 360_000 },
          { eventId: "e00000002", seq: 1, type: "VIDEO_HEARTBEAT", position: 15, rate: 1, clientTs: t + 15_000 }, // out of order
          { eventId: "e00000004", seq: 3, type: "VIDEO_PAUSE", position: 1080, clientTs: t + 720_000 },
        ],
        segments: [
          { segmentId: "s00000001", start: 0, end: 360, rate: 1, wallClockSeconds: 361, hidden: false },
          { segmentId: "s00000002", start: 720, end: 1080, rate: 1, wallClockSeconds: 360, hidden: false },
        ],
      }),
    );
    expect(res.status).toBe(202);
    expect(res.body.data.acceptedSegments).toBe(2);

    const detail = await agents.admin.get(`${base}/admin/learning/students/${ids.student}/courses/${courseId}`);
    expect(detail.status).toBe(200);
    const l = detail.body.data.lessons.find((x: { lessonId: string }) => x.lessonId === lessonId);
    expect(l.playback.uniqueCoveredSeconds).toBe(720);
    expect(l.playback.coveragePercent).toBe(40);
    expect(l.playback.unobserved).toEqual([{ start: 360, end: 720 }, { start: 1080, end: 1800 }]);
    expect(l.playback.seeksForward).toBe(1);
    expect(l.trackingState).toBe("TRACKED");
  });

  it("deduplicates repeated batches (network retry) without inflating coverage", async () => {
    const again = await agents.student.post(`${base}/student/telemetry/playback`).set("Origin", O).send(
      batch({
        events: [{ eventId: "e00000001", seq: 0, type: "VIDEO_START", position: 0, rate: 1, clientTs: Date.now() }],
        segments: [{ segmentId: "s00000001", start: 0, end: 360, rate: 1, wallClockSeconds: 361, hidden: false }],
      }),
    );
    expect(again.body.data.duplicateEvents).toBe(1);
    expect(again.body.data.acceptedSegments).toBe(0);
  });

  it("second tab replaying a covered range adds replay, not unique coverage; implausible jump flagged", async () => {
    await agents.student.post(`${base}/student/telemetry/playback`).set("Origin", O).send(
      batch({
        sessionId: `sess_${runId}_b`,
        segments: [
          { segmentId: "s0000000b1", start: 300, end: 420, rate: 2, wallClockSeconds: 60, hidden: true },
          { segmentId: "s0000000b2", start: 1080, end: 1800, rate: 1, wallClockSeconds: 10, hidden: false }, // impossible
        ],
      }),
    );
    const d = await agents.admin.get(`${base}/admin/learning/students/${ids.student}/courses/${courseId}`);
    const l = d.body.data.lessons.find((x: { lessonId: string }) => x.lessonId === lessonId);
    // 0-420 ∪ 720-1080 = 420 + 360 = 780
    expect(l.playback.uniqueCoveredSeconds).toBe(780);
    expect(l.playback.suspiciousSegments).toBe(1);
    expect(l.playback.replaySeconds).toBe(60);
    expect(l.playback.sessionsCount).toBe(2);
    expect(l.playback.maxPlaybackRate).toBe(2);
    expect(l.playback.hiddenPlaybackSeconds).toBe(120);
  });

  it("legacy completion does not create watched time; historical completion labelled", async () => {
    const r = await agents.student.post(`${base}/student/lessons/${lesson2Id}/complete`).set("Origin", O).send({});
    expect(r.status).toBe(200);
    // Simulate a completion recorded before telemetry existed.
    await prisma.lessonProgress.updateMany({ where: { studentId: ids.student, lessonId: lesson2Id }, data: { completedAt: new Date(Date.now() - 86_400_000 * 30) } });
    const d = await agents.admin.get(`${base}/admin/learning/students/${ids.student}/courses/${courseId}`);
    const l = d.body.data.lessons.find((x: { lessonId: string }) => x.lessonId === lesson2Id);
    expect(l.playback.uniqueCoveredSeconds).toBe(0);
    expect(l.completion.isCompleted).toBe(true);
    expect(l.trackingState).toBe("HISTORICAL_UNAVAILABLE");
  });

  /* ───────────── Tracking center auth ───────────── */

  it("tracking center: admin + super admin allowed, student denied; search is server-side", async () => {
    expect((await agents.student.get(`${base}/admin/learning/students?q=${encodeURIComponent(emails.student)}`)).status).toBe(403);
    const s = await agents.admin.get(`${base}/admin/learning/students?q=${encodeURIComponent(emails.student)}`);
    expect(s.status).toBe(200);
    expect(s.body.data.total).toBe(1);
    const o = await agents.superAdmin.get(`${base}/admin/learning/students/${ids.student}/overview`);
    expect(o.status).toBe(200);
    expect(o.body.data.courses[0].videoCoveragePercent).not.toBeNull();
    const tl = await agents.admin.get(`${base}/admin/learning/students/${ids.student}/timeline?courseId=${courseId}`);
    expect(tl.body.data.items.some((i: { type: string }) => i.type === "LESSON_COMPLETED")).toBe(true);
    expect(tl.body.data.items.some((i: { type: string }) => i.type === "VIDEO_SEEK")).toBe(true);
  });

  it("CSV export is audited and includes limitations", async () => {
    const r = await agents.admin.get(`${base}/admin/learning/students/${ids.student}/report.csv`);
    expect(r.status).toBe(200);
    expect(r.text).toMatch(/not proof of attention/);
    expect((await agents.admin.get(`${base}/admin/learning/students/not-a-student/report.csv`)).status).toBe(404);
    expect(await prisma.auditLog.count({ where: { actorId: ids.admin, action: "STUDENT_TRACKING_REPORT_EXPORTED" } })).toBe(1);
  });

  /* ───────────── Assignments ───────────── */

  it("PDF report: admin and super admin only, Arabic PDF bytes, audited", async () => {
    const url = `${base}/admin/learning/students/${ids.student}/report.pdf`;
    for (const who of ["admin", "superAdmin"] as const) {
      const r = await agents[who].get(url).buffer(true).parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on("data", (c: Buffer) => chunks.push(c));
        res.on("end", () => cb(null, Buffer.concat(chunks)));
      });
      expect(r.status).toBe(200);
      expect(r.headers["content-type"]).toMatch(/application\/pdf/);
      expect(r.headers["cache-control"]).toMatch(/no-store/);
      expect((r.body as Buffer).subarray(0, 5).toString("latin1")).toBe("%PDF-");
    }
    expect((await agents.student.get(url)).status).toBe(403);
    expect((await request(app).get(url)).status).toBe(401);
    expect((await agents.admin.get(`${base}/admin/learning/students/not-a-student/report.pdf`)).status).toBe(404);
    const audits = await prisma.auditLog.count({ where: { action: "STUDENT_TRACKING_REPORT_EXPORTED", entityId: ids.student, actorId: { in: [ids.admin, ids.superAdmin] } } });
    expect(audits).toBeGreaterThanOrEqual(2);
  }, 60_000);

  it("creates an assignment; publication blocked until rubric=100 and model answer exist", async () => {
    const c = await agents.admin.post(`${base}/admin/learning/courses/${courseId}/practical-assignments`).set("Origin", O).send({
      lessonId,
      title: "مقال سيو عن القهوة",
      instructions: "اكتب مقالًا من 600 كلمة عن فوائد القهوة مستهدفًا الكلمة المفتاحية 'فوائد القهوة'.",
      evaluatorNotes: SECRET_NOTES,
    });
    expect(c.status).toBe(201);
    assignmentId = c.body.data.id;
    expect(c.body.data.status).toBe("DRAFT");

    const bad = await agents.admin.put(`${base}/admin/learning/practical-assignments/${assignmentId}/rubric`).set("Origin", O).send({
      criteria: [
        { key: "a", title: "معيار أ", maxPoints: 50 },
        { key: "b", title: "معيار ب", maxPoints: 40 },
      ],
    });
    expect(bad.status).toBe(200);
    const p1 = await agents.admin.post(`${base}/admin/learning/practical-assignments/${assignmentId}/publish`).set("Origin", O);
    expect(p1.status).toBe(400);
    expect(JSON.stringify(p1.body)).toMatch(/100/);

    const tpl = (await agents.admin.get(`${base}/admin/learning/rubric-templates`)).body.data.seo_article.criteria;
    await agents.admin.put(`${base}/admin/learning/practical-assignments/${assignmentId}/rubric`).set("Origin", O).send({ criteria: tpl });
    const p2 = await agents.admin.post(`${base}/admin/learning/practical-assignments/${assignmentId}/publish`).set("Origin", O);
    expect(p2.status).toBe(400);
    expect(JSON.stringify(p2.body)).toMatch(/model_answer/);

    const ma = await agents.admin.post(`${base}/admin/learning/practical-assignments/${assignmentId}/files/MODEL_ANSWER`).set("Origin", O).send({ fileName: "model.txt", dataUrl: txt(SECRET_MODEL_ANSWER) });
    expect(ma.status).toBe(201);
    const task = await agents.admin.post(`${base}/admin/learning/practical-assignments/${assignmentId}/files/STUDENT_TASK`).set("Origin", O).send({ fileName: "task.pdf", dataUrl: await pdf("Task: write an SEO article about coffee benefits.") });
    expect(task.status).toBe(201);
    const marked = await agents.admin.patch(`${base}/admin/learning/practical-assignments/${assignmentId}`).set("Origin", O).send({ evaluatorNotes: "DRAFT — ACADEMIC REVIEW REQUIRED" });
    expect(marked.status).toBe(200);
    const pDraft = await agents.admin.post(`${base}/admin/learning/practical-assignments/${assignmentId}/publish`).set("Origin", O);
    expect(pDraft.status).toBe(400);
    expect(JSON.stringify(pDraft.body)).toMatch(/academic_approval/);
    expect((await agents.admin.patch(`${base}/admin/learning/practical-assignments/${assignmentId}`).set("Origin", O).send({ evaluatorNotes: null })).status).toBe(200);
    const p3 = await agents.admin.post(`${base}/admin/learning/practical-assignments/${assignmentId}/publish`).set("Origin", O);
    expect(p3.status).toBe(200);
    expect(p3.body.data.status).toBe("PUBLISHED");
    expect(await prisma.auditLog.count({ where: { entityId: assignmentId, action: "PRACTICAL_RUBRIC_CHANGED" } })).toBe(2);
  });

  it("student view never contains the model answer or evaluator notes; model answer file not downloadable", async () => {
    const r = await agents.student.get(`${base}/student/lessons/${lessonId}/practical-assignments`);
    expect(r.status).toBe(200);
    const body = JSON.stringify(r.body);
    expect(body).not.toMatch(/SECRET-MODEL-ANSWER/);
    expect(body).not.toMatch(/SECRET-EVALUATOR-NOTES/);
    expect(body).not.toMatch(/satisfactory/);
    const a = r.body.data.items[0];
    expect(a.files).toHaveLength(1);
    const dl = await agents.student.get(`${base}/student/practical-assignments/${assignmentId}/files/${a.files[0].id}`);
    expect(dl.status).toBe(200);
    expect(dl.headers["cache-control"]).toMatch(/no-store/);
    const modelRes = await prisma.practicalAssignmentResource.findFirstOrThrow({ where: { assignmentId, kind: "MODEL_ANSWER" } });
    expect((await agents.student.get(`${base}/student/practical-assignments/${assignmentId}/files/${modelRes.id}`)).status).toBe(404);
    expect((await agents.outsider.get(`${base}/student/lessons/${lessonId}/practical-assignments`)).status).toBe(403);
  });

  it("rejects unsupported, disguised, empty and oversized files", async () => {
    const url = `${base}/student/practical-assignments/${assignmentId}/submissions`;
    const exe = `data:application/pdf;base64,${Buffer.from("MZ\x90\x00binary-exe").toString("base64")}`;
    expect((await agents.student.post(url).set("Origin", O).send({ fileName: "x.pdf", dataUrl: exe })).body.error.code).toBe("UNSUPPORTED_FILE");
    expect((await agents.student.post(url).set("Origin", O).send({ fileName: "x.png", dataUrl: txt("hello") })).body.error.code).toBe("UNSUPPORTED_FILE");
    expect((await agents.student.post(url).set("Origin", O).send({ fileName: "x.txt", dataUrl: txt("  قصير  ") })).body.error.code).toBe("EMPTY_SUBMISSION");
    const big = txt("ا".repeat(6 * 1024 * 1024));
    expect((await agents.student.post(url).set("Origin", O).send({ fileName: "x.txt", dataUrl: big })).body.error.code).toBe("FILE_TOO_LARGE");
    expect(await prisma.practicalSubmission.count({ where: { assignmentId } })).toBe(0);
  });

  it("rejects corrupted PDF, macro-enabled DOCX, zip bombs and DOCX disguised as PDF; parsing is bounded", async () => {
    const url = `${base}/student/practical-assignments/${assignmentId}/submissions`;
    const send = (fileName: string, dataUrl: string) => agents.student.post(url).set("Origin", O).send({ fileName, dataUrl });
    const corrupt = `data:application/pdf;base64,${Buffer.from("%PDF-1.7\n%garbage-not-a-real-pdf\n" + "x".repeat(500)).toString("base64")}`;
    expect((await send("c.pdf", corrupt)).body.error.code).toBe("CORRUPTED_FILE");

    const macro = new JSZip();
    macro.file("[Content_Types].xml", "<Types/>");
    macro.file("word/document.xml", "<w:document/>");
    macro.file("word/vbaProject.bin", Buffer.from("Attribute VB_Name = AutoOpen"));
    const macroUrl = `data:application/vnd.ms-word.document.macroEnabled.12;base64,${(await macro.generateAsync({ type: "nodebuffer" })).toString("base64")}`;
    expect((await send("m.docx", macroUrl)).body.error.code).toBe("UNSUPPORTED_FILE");
    expect((await send("m.docm", macroUrl)).body.error.code).toBe("UNSUPPORTED_FILE");

    const bomb = new JSZip();
    bomb.file("[Content_Types].xml", "<Types/>");
    bomb.file("word/document.xml", "<w:document>" + "A".repeat(80 * 1024 * 1024) + "</w:document>");
    const bombBuf = await bomb.generateAsync({ type: "nodebuffer", compression: "DEFLATE", compressionOptions: { level: 9 } });
    expect(bombBuf.length).toBeLessThan(1024 * 1024);
    expect((await send("bomb.docx", `data:application/octet-stream;base64,${bombBuf.toString("base64")}`)).body.error.code).toBe("FILE_TOO_COMPLEX");

    const realDocx = await docx(LONG);
    expect((await send("renamed.pdf", realDocx)).body.error.code).toBe("UNSUPPORTED_FILE");
    expect(await prisma.practicalSubmission.count({ where: { assignmentId } })).toBe(0);
  }, 120_000);

  it("telemetry has its own small body limit; malformed JSON is a 400, not a 500; uploads keep the larger limit", async () => {
    const huge = batch({ events: [], segments: [], padding: "x".repeat(300 * 1024) });
    expect((await agents.student.post(`${base}/student/telemetry/playback`).set("Origin", O).send(huge)).status).toBe(413);
    const bad = await agents.student.post(`${base}/student/telemetry/playback`).set("Origin", O).set("Content-Type", "application/json").send("{not json");
    expect(bad.status).toBe(400);
    expect(bad.body.error.code).toBe("INVALID_JSON");
    // A ~3 MB upload body is still parsed (then validated by the upload rules, not rejected by the JSON parser).
    const r = await agents.student.post(`${base}/student/practical-assignments/${assignmentId}/submissions`).set("Origin", O).send({ fileName: "x.png", dataUrl: txt("ب".repeat(1_500_000)) });
    expect(r.status).toBe(400);
    expect(r.body.error.code).toBe("UNSUPPORTED_FILE");
  });

  it("79 and 80 require revision, 81 passes; history preserved; lost points explained", async () => {
    const url = `${base}/student/practical-assignments/${assignmentId}/submissions`;
    const s79 = await agents.student.post(url).set("Origin", O).send({ fileName: "a.txt", dataUrl: txt(`[[MOCK_SCORE:79]]${LONG}`) });
    expect(s79.status).toBe(201);
    // In-flight protection
    expect((await agents.student.post(url).set("Origin", O).send({ fileName: "b.txt", dataUrl: txt(`[[MOCK_SCORE:80]]${LONG}`) })).status).toBe(409);
    await drainQueue();
    let st = await agents.student.get(`${base}/student/practical-submissions/${s79.body.data.submissionId}`);
    expect(st.body.data.status).toBe("REVISION_REQUIRED");
    expect(st.body.data.evaluation.totalScore).toBe(79);
    expect(st.body.data.evaluation.isMock).toBe(true);
    const lost = st.body.data.evaluation.criteria.reduce((a: number, c: { lostPoints: number }) => a + c.lostPoints, 0);
    expect(lost).toBe(21);

    // Identical content again → no new attempt, no AI cost
    const dup = await agents.student.post(url).set("Origin", O).send({ fileName: "a.txt", dataUrl: txt(`[[MOCK_SCORE:79]]${LONG}`) });
    expect(dup.body.data.duplicate).toBe(true);

    const s80 = await agents.student.post(url).set("Origin", O).send({ fileName: "b.docx", dataUrl: await docx(`[[MOCK_SCORE:80]]${LONG}`) });
    expect(s80.status).toBe(201);
    await drainQueue();
    st = await agents.student.get(`${base}/student/practical-submissions/${s80.body.data.submissionId}`);
    expect(st.body.data.status).toBe("REVISION_REQUIRED");
    expect(st.body.data.evaluation.totalScore).toBe(80);

    const s81 = await agents.student.post(url).set("Origin", O).send({ fileName: "c.pdf", dataUrl: await pdf(`[[MOCK_SCORE:81]] ${"This is a corrected article about coffee benefits. ".repeat(4)}`) });
    expect(s81.status).toBe(201);
    await drainQueue();
    st = await agents.student.get(`${base}/student/practical-submissions/${s81.body.data.submissionId}`);
    expect(st.body.data.status).toBe("PASSED");
    expect(st.body.data.evaluation.totalScore).toBe(81);

    const list = await agents.student.get(`${base}/student/lessons/${lessonId}/practical-assignments`);
    expect(list.body.data.items[0].attempts.map((a: { attemptNo: number }) => a.attemptNo)).toEqual([3, 2, 1]);
    expect(list.body.data.items[0].passed).toBe(true);
    // After passing, no further attempts
    expect((await agents.student.post(url).set("Origin", O).send({ fileName: "d.txt", dataUrl: txt(`[[MOCK_SCORE:90]]${LONG}`) })).status).toBe(409);
    // Student cannot read another student's submission
    expect((await agents.student2.get(`${base}/student/practical-submissions/${s81.body.data.submissionId}`)).status).toBe(404);
    expect((await agents.student2.get(`${base}/student/practical-submissions/${s81.body.data.submissionId}/file`)).status).toBe(404);
  });

  it("provider failures never consume academic attempts; stale jobs recover; concurrent claims are exclusive", async () => {
    const url = `${base}/student/practical-assignments/${assignmentId}/submissions`;
    const t = await agents.student2.post(url).set("Origin", O).send({ fileName: "t.txt", dataUrl: txt(`[[MOCK_FAIL_TRANSIENT]]${LONG}`) });
    const subId = t.body.data.submissionId;
    await svc.runEvaluationBatch(1);
    let sub = await prisma.practicalSubmission.findUniqueOrThrow({ where: { id: subId }, include: { job: true, evaluations: true } });
    expect(sub.status).toBe("QUEUED");
    expect(sub.job!.status).toBe("QUEUED");
    expect(sub.job!.lastError).toMatch(/transient/);
    expect(sub.evaluations).toHaveLength(0);

    // Simulate crash mid-run: RUNNING with an old lock → reclaimed.
    await prisma.evaluationJob.update({ where: { submissionId: subId }, data: { status: "RUNNING", lockedAt: new Date(Date.now() - 30 * 60_000), lockedBy: "dead-worker", runAfter: new Date() } });
    const claims = await Promise.all([1, 2, 3, 4, 5].map((i) => svc.claimNextJob(`w${i}`)));
    expect(claims.filter(Boolean)).toHaveLength(1);

    // Exhaust retries → PROCESSING_FAILED (not an academic failure).
    await prisma.evaluationJob.update({ where: { submissionId: subId }, data: { status: "QUEUED", attempts: 3, runAfter: new Date(), lockedAt: null, lockedBy: null } });
    await svc.runEvaluationBatch(1);
    sub = await prisma.practicalSubmission.findUniqueOrThrow({ where: { id: subId }, include: { job: true, evaluations: true } });
    expect(sub.status).toBe("PROCESSING_FAILED");
    expect(sub.finalScore).toBeNull();

    // Permanent provider error → manual review.
    const p = await agents.student2.post(url).set("Origin", O).send({ fileName: "p.txt", dataUrl: txt(`[[MOCK_FAIL_PERMANENT]]${LONG}`) });
    await drainQueue();
    expect((await prisma.practicalSubmission.findUniqueOrThrow({ where: { id: p.body.data.submissionId } })).status).toBe("PROCESSING_FAILED"); // provider API error: never an academic attempt
    // Failed-processing attempts (transient and permanent provider errors) are excluded from the attempt count
    const list = await agents.student2.get(`${base}/student/lessons/${lessonId}/practical-assignments`);
    expect(list.body.data.items[0].attemptsUsed).toBe(0);
  });

  it("invalid AI output is retried then routed to manual review; audited manual review keeps original AI record", async () => {
    const url = `${base}/student/practical-assignments/${assignmentId}/submissions`;
    // student2's latest is MANUAL_REVIEW_REQUIRED (not in-flight) so a new attempt is allowed
    const inv = await agents.student2.post(url).set("Origin", O).send({ fileName: "i.txt", dataUrl: txt(`[[MOCK_INVALID]]${LONG}`) });
    const subId = inv.body.data.submissionId;
    for (let i = 0; i < 6; i++) {
      await prisma.evaluationJob.updateMany({ where: { submissionId: subId, status: "QUEUED" }, data: { runAfter: new Date() } });
      await svc.runEvaluationBatch(1);
    }
    const sub = await prisma.practicalSubmission.findUniqueOrThrow({ where: { id: subId } });
    expect(sub.status).toBe("MANUAL_REVIEW_REQUIRED");

    expect((await agents.student2.post(`${base}/admin/learning/practical-submissions/${subId}/review`).set("Origin", O).send({ newScore: 90, reason: "محاولة غير مصرح بها" })).status).toBe(403);
    const r = await agents.admin.post(`${base}/admin/learning/practical-submissions/${subId}/review`).set("Origin", O).send({ newScore: 85, reason: "مراجعة يدوية بعد تعذر التقييم الآلي" });
    expect(r.status).toBe(200);
    expect(r.body.data.status).toBe("PASSED");
    expect(await prisma.practicalReview.count({ where: { submissionId: subId } })).toBe(1);
    expect(await prisma.auditLog.count({ where: { entityId: subId, action: "PRACTICAL_MANUAL_REVIEW" } })).toBe(1);
  });

  it("rubric edits after publication do not rewrite historical evaluations", async () => {
    const before = await prisma.practicalEvaluation.findMany({ where: { submission: { assignmentId } }, select: { id: true, totalScore: true } });
    await agents.admin.put(`${base}/admin/learning/practical-assignments/${assignmentId}/rubric`).set("Origin", O).send({ criteria: [{ key: "only", title: "معيار واحد", maxPoints: 100 }] });
    const after = await prisma.practicalEvaluation.findMany({ where: { submission: { assignmentId } }, select: { id: true, totalScore: true } });
    expect(after).toEqual(before);
    const versions = await prisma.practicalSubmission.findMany({ where: { assignmentId }, select: { version: { select: { rubricJson: true } } } });
    expect(JSON.stringify(versions[0].version.rubricJson)).toMatch(/content_quality/);
  });

  /* ───────────── Qualification ───────────── */

  it("qualification is fully automatic: >80 passes, ≤80 needs revision, all required passed → QUALIFIED; no certificate", async () => {
    let q = await agents.admin.get(`${base}/admin/learning/students/${ids.student}/courses/${courseId}/qualification`);
    expect(q.body.data.status).toBe("NOT_CONFIGURED");
    expect((await agents.student.put(`${base}/admin/learning/courses/${courseId}/qualification-policy`).set("Origin", O).send({ enabled: true })).status).toBe(403);
    await agents.admin.put(`${base}/admin/learning/courses/${courseId}/qualification-policy`).set("Origin", O).send({ enabled: true, requireAllRequiredTasks: true });

    // Add a second required task that student hasn't attempted → not met.
    const c2 = await agents.admin.post(`${base}/admin/learning/courses/${courseId}/practical-assignments`).set("Origin", O).send({ lessonId: lesson2Id, title: "مهمة وصف منتج", instructions: "اكتب وصفًا لمنتج سماعات لاسلكية لا يقل عن 150 كلمة.", modelAnswerText: SECRET_MODEL_ANSWER });
    const tpl = (await agents.admin.get(`${base}/admin/learning/rubric-templates`)).body.data.product_description.criteria;
    await agents.admin.put(`${base}/admin/learning/practical-assignments/${c2.body.data.id}/rubric`).set("Origin", O).send({ criteria: tpl });
    expect((await agents.admin.post(`${base}/admin/learning/practical-assignments/${c2.body.data.id}/publish`).set("Origin", O)).status).toBe(200);

    q = await agents.admin.get(`${base}/admin/learning/students/${ids.student}/courses/${courseId}/qualification`);
    expect(q.body.data.status).toBe("IN_PROGRESS");
    expect(q.body.data.missingRequired).toEqual(["مهمة وصف منتج"]);
    expect(q.body.data).not.toHaveProperty("derivedStatus");
    // Enabling the policy qualified the student on the single task they had passed; publishing a new
    // required task reopened it automatically. Count further transitions relative to this point.
    const ev = (type: string) => prisma.learningEvent.count({ where: { studentId: ids.student, courseId, type } });
    const notes = () => prisma.notification.count({ where: { userId: ids.student, title: { contains: "مؤهَّلًا" } } });
    const audits = () => prisma.auditLog.count({ where: { entityId: courseId, action: "QUALIFICATION_AUTO_QUALIFIED" } });
    expect(await ev("QUALIFICATION_ACHIEVED")).toBe(1);
    expect(await ev("QUALIFICATION_LOST")).toBe(1);
    const [a0, n0, au0] = [await ev("QUALIFICATION_ACHIEVED"), await notes(), await audits()];
    // The manual approval endpoint no longer exists.
    expect((await agents.superAdmin.post(`${base}/admin/learning/students/${ids.student}/courses/${courseId}/qualification-decision`).set("Origin", O).send({ status: "QUALIFIED", reason: "اعتماد يدوي" })).status).toBe(404);

    // Exactly 80 is not a pass → revision required, not qualified.
    expect((await agents.student.post(`${base}/student/practical-assignments/${c2.body.data.id}/submissions`).set("Origin", O).send({ fileName: "p.txt", dataUrl: txt(`[[MOCK_SCORE:80]]${LONG}`) })).status).toBe(201);
    await drainQueue();
    q = await agents.admin.get(`${base}/admin/learning/students/${ids.student}/courses/${courseId}/qualification`);
    expect(q.body.data.status).toBe("REVISION_REQUIRED");
    expect(await ev("QUALIFICATION_ACHIEVED")).toBe(a0);

    // Resubmission above 80 → automatically QUALIFIED, with event, audit and student notification.
    expect((await agents.student.post(`${base}/student/practical-assignments/${c2.body.data.id}/submissions`).set("Origin", O).send({ fileName: "p.txt", dataUrl: txt(`[[MOCK_SCORE:95]]${LONG}`) })).status).toBe(201);
    await drainQueue();
    q = await agents.admin.get(`${base}/admin/learning/students/${ids.student}/courses/${courseId}/qualification`);
    expect(q.body.data.status).toBe("QUALIFIED");
    expect(q.body.data.skillBreakdown.length).toBeGreaterThan(0);
    const studentView = await agents.student.get(`${base}/student/courses/${courseId}/qualification`);
    expect(studentView.status).toBe(200);
    expect(studentView.body.data.status).toBe("QUALIFIED");
    expect(await ev("QUALIFICATION_ACHIEVED")).toBe(a0 + 1);
    expect(await audits()).toBe(au0 + 1);
    expect(await notes()).toBe(n0 + 1);

    // Recalculation is idempotent: no duplicate events or notifications.
    const { syncAutomaticQualification } = await import("../services/qualification.service.js");
    expect(await syncAutomaticQualification(courseId)).toEqual({ qualified: [], lost: [] });
    expect(await notes()).toBe(n0 + 1);

    // A newly published required task automatically re-opens qualification.
    const c3 = await agents.admin.post(`${base}/admin/learning/courses/${courseId}/practical-assignments`).set("Origin", O).send({ lessonId: lesson2Id, title: "مهمة مؤقتة", instructions: "اكتب وصفًا لمنتج آخر لا يقل عن 150 كلمة.", modelAnswerText: SECRET_MODEL_ANSWER });
    await agents.admin.put(`${base}/admin/learning/practical-assignments/${c3.body.data.id}/rubric`).set("Origin", O).send({ criteria: tpl });
    await agents.admin.post(`${base}/admin/learning/practical-assignments/${c3.body.data.id}/publish`).set("Origin", O);
    q = await agents.admin.get(`${base}/admin/learning/students/${ids.student}/courses/${courseId}/qualification`);
    expect(q.body.data.status).toBe("IN_PROGRESS");
    expect(await ev("QUALIFICATION_LOST")).toBe(2);
    // Archiving it restores QUALIFIED automatically (a second, legitimate transition).
    expect((await agents.admin.post(`${base}/admin/learning/practical-assignments/${c3.body.data.id}/status`).set("Origin", O).send({ status: "ARCHIVED" })).status).toBe(200);
    q = await agents.admin.get(`${base}/admin/learning/students/${ids.student}/courses/${courseId}/qualification`);
    expect(q.body.data.status).toBe("QUALIFIED");
    expect(await ev("QUALIFICATION_ACHIEVED")).toBe(a0 + 2);

    // Evaluation history preserved.
    expect(await prisma.practicalSubmission.count({ where: { assignmentId: c2.body.data.id, studentId: ids.student } })).toBe(2);
    expect(await prisma.certificate.count({ where: { studentId: ids.student } })).toBe(0);
  });

  it("readiness and ops summary report real state", async () => {
    const r = await agents.admin.get(`${base}/admin/learning/readiness?courseIds=${courseId}`);
    expect(r.body.data.items[0].published).toBe(2);
    const ops = await agents.admin.get(`${base}/admin/learning/evaluation-ops`);
    expect(ops.body.data.provider).toBe("mock");
  });

  /* ───────────── Financial gate (fail-closed) — fake non-mock provider, never a real API ───────────── */

  describe("practical AI grading switch (no application spending limits)", () => {
    const saved: Record<string, string | undefined> = {};
    const KEYS = ["PRACTICAL_AI_PROVIDER", "PRACTICAL_AI_DAILY_LIMIT", "PRACTICAL_GEMINI_API_KEY", "PRACTICAL_GEMINI_MODEL", "OPENAI_API_KEY", "OPENAI_PRACTICAL_MODEL"];
    const P = () => import("../services/practicalEvaluator.provider.js");
    let calls = 0;
    let mode: "ok" | "transient" | "api-error" | "refusal" = "ok";
    const fake = {
      name: "fake-gemini",
      async evaluate(input: import("../services/practicalEvaluator.provider.js").EvaluationInput) {
        calls++;
        const prov = await P();
        if (mode === "transient") throw new prov.ProviderTransientError("gemini 429");
        if (mode === "api-error") throw new prov.ProviderPermanentError("gemini 403: permission", "GEMINI_403");
        if (mode === "refusal") throw new prov.ProviderPermanentError("gemini blocked: SAFETY", "MODEL_REFUSAL");
        const out = await new prov.MockPracticalEvaluator().evaluate({ ...input, submissionText: `[[MOCK_SCORE:70]] ${input.submissionText}` });
        return { ...out, provider: "fake-gemini", model: "fake", isMock: false, inputTokens: 1000, outputTokens: 500, costMicroUsd: 30_000 };
      },
    };
    let attemptNo = 100;
    const created: string[] = [];
    async function setSwitch(enabled: boolean) {
      await prisma.appSetting.upsert({ where: { key: "practical_ai_activation" }, create: { key: "practical_ai_activation", valueJson: { enabled } }, update: { valueJson: { enabled } } });
      (await import("../services/practicalActivation.service.js")).__resetActivationCache();
    }
    async function queuedSubmission() {
      const a = await prisma.practicalAssignment.findUniqueOrThrow({ where: { id: assignmentId } });
      const s = await prisma.practicalSubmission.create({
        data: { assignmentId, versionId: a.publishedVersionId!, studentId: ids.student2, courseId, attemptNo: attemptNo++, status: "QUEUED", extractedText: LONG, contentHash: randomBytes(8).toString("hex"), job: { create: {} } },
      });
      created.push(s.id);
      return s.id;
    }
    async function claimFor(id: string, worker: string) {
      await prisma.evaluationJob.updateMany({ where: { status: "QUEUED", submissionId: { not: id } }, data: { status: "FAILED" } });
      const job = await svc.claimNextJob(worker);
      expect(job?.submissionId).toBe(id);
      return job!;
    }

    beforeAll(async () => {
      for (const k of KEYS) saved[k] = process.env[k];
      await drainQueue();
    });
    afterAll(async () => {
      for (const k of KEYS) (saved[k] === undefined ? delete process.env[k] : (process.env[k] = saved[k]));
      await prisma.practicalSubmission.deleteMany({ where: { id: { in: created } } });
      await prisma.appSetting.deleteMany({ where: { key: "practical_ai_activation" } });
      (await import("../services/practicalActivation.service.js")).__resetActivationCache();
    });

    it("switched OFF (default): no provider call, job waits, no attempt consumed", async () => {
      await prisma.appSetting.deleteMany({ where: { key: "practical_ai_activation" } });
      (await import("../services/practicalActivation.service.js")).__resetActivationCache();
      const id = await queuedSubmission();
      calls = 0;
      expect(await svc.processJob(await claimFor(id, "off"), fake, "off")).toBe("grading-disabled");
      expect(calls).toBe(0);
      const j = await prisma.evaluationJob.findUniqueOrThrow({ where: { submissionId: id } });
      expect([j.status, j.attempts, j.lastError]).toEqual(["QUEUED", 0, "AI_GRADING_DISABLED"]);
      expect((await prisma.practicalSubmission.findUniqueOrThrow({ where: { id } })).status).toBe("QUEUED");
    });

    it("switched ON: grades with no budget, reservation or daily limit; cost is still recorded for reporting", async () => {
      await setSwitch(true);
      process.env.PRACTICAL_AI_DAILY_LIMIT = "1"; // legacy variable: must be ignored
      mode = "ok";
      calls = 0;
      for (let i = 0; i < 3; i++) {
        const id = await queuedSubmission();
        expect(await svc.processJob(await claimFor(id, `on${i}`), fake, `on${i}`)).toBe("REVISION_REQUIRED");
        expect((await prisma.practicalEvaluation.findFirstOrThrow({ where: { submissionId: id } })).costMicroUsd).toBe(30_000);
      }
      expect(calls).toBe(3);
    });

    it("provider quota/transient error (429): retried later, submission stays queued, attempt not consumed", async () => {
      await setSwitch(true);
      mode = "transient";
      const id = await queuedSubmission();
      expect(await svc.processJob(await claimFor(id, "q"), fake, "q")).toBe("retry");
      const j = await prisma.evaluationJob.findUniqueOrThrow({ where: { submissionId: id } });
      expect(j.status).toBe("QUEUED");
      expect(j.runAfter.getTime()).toBeGreaterThan(Date.now());
      expect((await prisma.practicalSubmission.findUniqueOrThrow({ where: { id } })).status).toBe("QUEUED");
      await prisma.evaluationJob.update({ where: { id: j.id }, data: { status: "FAILED" } });
    });

    it("provider API error (403): PROCESSING_FAILED (not counted as an attempt); model refusal goes to a human", async () => {
      await setSwitch(true);
      mode = "api-error";
      const id = await queuedSubmission();
      expect(await svc.processJob(await claimFor(id, "e"), fake, "e")).toBe("PROCESSING_FAILED");
      mode = "refusal";
      const id2 = await queuedSubmission();
      expect(await svc.processJob(await claimFor(id2, "r"), fake, "r")).toBe("MANUAL_REVIEW_REQUIRED");
      mode = "ok";
    });

    it("duplicate evaluation prevention: an already-evaluated submission is never sent to the provider again", async () => {
      await setSwitch(true);
      mode = "ok";
      const id = await queuedSubmission();
      calls = 0;
      await svc.processJob(await claimFor(id, "e1"), fake, "e1");
      expect(calls).toBe(1);
      await prisma.evaluationJob.update({ where: { submissionId: id }, data: { status: "QUEUED", runAfter: new Date() } });
      expect(await svc.processJob(await claimFor(id, "e2"), fake, "e2")).toBe("already-evaluated");
      expect(calls).toBe(1);
      expect(await prisma.practicalEvaluation.count({ where: { submissionId: id } })).toBe(1);
    });

    it("admin preview cannot bypass the switch (OFF → 503 before any provider call)", async () => {
      await setSwitch(false);
      process.env.PRACTICAL_AI_PROVIDER = "gemini";
      process.env.PRACTICAL_GEMINI_API_KEY = "fake-key-never-called";
      process.env.PRACTICAL_GEMINI_MODEL = "fake-model";
      const r = await agents.admin.post(`${base}/admin/learning/practical-assignments/${assignmentId}/preview`).set("Origin", O).send({ sampleText: LONG });
      expect(r.status).toBe(503);
      expect(r.body.error.code).toBe("AI_GRADING_DISABLED");
      process.env.PRACTICAL_AI_PROVIDER = "mock";
    });

    it("no automatic OpenAI fallback; students cannot submit when evaluation is unavailable", async () => {
      await setSwitch(true);
      delete process.env.PRACTICAL_AI_PROVIDER;
      delete process.env.PRACTICAL_GEMINI_API_KEY;
      delete process.env.PRACTICAL_GEMINI_MODEL;
      process.env.OPENAI_API_KEY = "sk-fake-never-called";
      process.env.OPENAI_PRACTICAL_MODEL = "fake";
      expect(await svc.practicalAiAvailable()).toBe(false);
      const list = await agents.student.get(`${base}/student/lessons/${lessonId}/practical-assignments`);
      expect(list.body.data.items.find((x: { id: string }) => x.id === assignmentId).evaluationAvailable).toBe(false);
      const before = await prisma.practicalSubmission.count({ where: { assignmentId } });
      const r = await agents.student.post(`${base}/student/practical-assignments/${assignmentId}/submissions`).set("Origin", O).send({ fileName: "x.txt", dataUrl: txt(LONG) });
      expect(r.status).toBe(503);
      expect(await prisma.practicalSubmission.count({ where: { assignmentId } })).toBe(before);
      const id = await queuedSubmission();
      await prisma.evaluationJob.updateMany({ where: { status: "QUEUED", submissionId: { not: id } }, data: { status: "FAILED" } });
      await svc.runEvaluationBatch(1);
      const j = await prisma.evaluationJob.findUniqueOrThrow({ where: { submissionId: id } });
      expect([j.status, j.lastError, j.attempts]).toEqual(["QUEUED", "AI_NOT_CONFIGURED", 0]);
      process.env.PRACTICAL_AI_PROVIDER = "mock";
    });
  });

  /* ───────────── Academic review workspace + admin activation (no deployment needed) ───────────── */

  describe("academic review and grading activation", () => {
    const savedEnv: Record<string, string | undefined> = {};
    const KEYS = ["PRACTICAL_AI_PROVIDER", "PRACTICAL_GEMINI_API_KEY", "PRACTICAL_GEMINI_MODEL"];
    let draftId: string;
    beforeAll(() => {
      for (const k of KEYS) savedEnv[k] = process.env[k];
    });
    afterAll(async () => {
      for (const k of KEYS) (savedEnv[k] === undefined ? delete process.env[k] : (process.env[k] = savedEnv[k]));
      await prisma.appSetting.deleteMany({ where: { key: "practical_ai_activation" } });
      (await import("../services/practicalActivation.service.js")).__resetActivationCache();
    });

    it("lists drafts across courses; approval strips the marker, is audited and does not publish", async () => {
      const c = await agents.admin.post(`${base}/admin/learning/courses/${courseId}/practical-assignments`).set("Origin", O).send({
        lessonId: lesson2Id,
        title: "مسودة: وصف منتج",
        instructions: "اكتب وصفًا تسويقيًا لمنتج سماعات لاسلكية في 150 كلمة على الأقل.",
        modelAnswerText: SECRET_MODEL_ANSWER,
        evaluatorNotes: "DRAFT — ACADEMIC REVIEW REQUIRED\nملاحظة للمراجع: تحقق من الملاءمة.",
      });
      expect(c.status).toBe(201);
      draftId = c.body.data.id;
      // Rubric incomplete → approval refused
      expect((await agents.admin.post(`${base}/admin/learning/practical-assignments/${draftId}/academic-approval`).set("Origin", O)).status).toBe(400);
      const tpl = (await agents.admin.get(`${base}/admin/learning/rubric-templates`)).body.data.seo_article.criteria;
      await agents.admin.put(`${base}/admin/learning/practical-assignments/${draftId}/rubric`).set("Origin", O).send({ criteria: tpl });

      const list = await agents.superAdmin.get(`${base}/admin/learning/academic-review`);
      expect(list.status).toBe(200);
      const course = list.body.data.courses.find((x: { course: { id: string } }) => x.course.id === courseId);
      const row = course.assignments.find((r: { id: string }) => r.id === draftId);
      expect(row).toMatchObject({ needsAcademicApproval: true, rubricTotal: 100, status: "DRAFT", ready: false });
      expect(row.missing.join(" ")).toMatch(/اعتماد|أكاديمي/);
      expect((await agents.student.get(`${base}/admin/learning/academic-review`)).status).toBe(403);

      const ap = await agents.admin.post(`${base}/admin/learning/practical-assignments/${draftId}/academic-approval`).set("Origin", O);
      expect(ap.status).toBe(200);
      expect(ap.body.data.status).toBe("DRAFT");
      expect(ap.body.data.evaluatorNotes).toBe("ملاحظة للمراجع: تحقق من الملاءمة.");
      const d = ap.body.data;
      expect(JSON.stringify([d.title, d.instructions, d.modelAnswerText, d.evaluatorNotes])).not.toMatch(/ACADEMIC REVIEW REQUIRED/);
      expect(d.readiness.items.find((x: { key: string }) => x.key === "academic_approval").ok).toBe(true);
      expect(await prisma.auditLog.count({ where: { entityId: draftId, action: "PRACTICAL_ACADEMIC_APPROVED" } })).toBe(1);
      expect((await agents.admin.post(`${base}/admin/learning/practical-assignments/${draftId}/academic-approval`).set("Origin", O)).status).toBe(409);
      // Students still cannot see it until it is explicitly published.
      const stu = await agents.student.get(`${base}/student/lessons/${lesson2Id}/practical-assignments`);
      expect(stu.body.data.items.some((x: { id: string }) => x.id === draftId)).toBe(false);
    });

    it("activation toggle: SUPER_ADMIN only, single ON/OFF, takes effect without restart, audited, reversible", async () => {
      process.env.PRACTICAL_AI_PROVIDER = "gemini";
      process.env.PRACTICAL_GEMINI_API_KEY = "fake-key-never-called";
      process.env.PRACTICAL_GEMINI_MODEL = "fake-model";
      const url = `${base}/admin/learning/ai-grading-activation`;
      const g = await agents.admin.get(url);
      expect(g.status).toBe(200);
      expect(g.body.data.enabled).toBe(false);
      expect(await svc.practicalAiAvailable()).toBe(false);

      expect((await agents.admin.put(url).set("Origin", O).send({ enabled: true })).status).toBe(403);
      expect((await agents.student.put(url).set("Origin", O).send({ enabled: true })).status).toBe(403);
      expect((await agents.superAdmin.put(url).set("Origin", O).send({ enabled: true, monthlyBudgetUsd: 5 })).status).toBe(400);
      expect((await agents.superAdmin.put(url).set("Origin", O).send({ enabled: "yes" })).status).toBe(400);
      expect(await svc.practicalAiAvailable()).toBe(false);

      const on = await agents.superAdmin.put(url).set("Origin", O).send({ enabled: true });
      expect(on.status).toBe(200);
      expect(await svc.practicalAiAvailable()).toBe(true);
      expect((await agents.admin.get(url)).body.data.enabled).toBe(true);
      const ops = await agents.superAdmin.get(`${base}/admin/learning/evaluation-ops`);
      expect(ops.body.data.gradingEnabled).toBe(true);
      expect(ops.body.data).not.toHaveProperty("monthlyBudgetUsd");
      expect(await prisma.auditLog.count({ where: { action: "PRACTICAL_AI_GRADING_ENABLED" } })).toBeGreaterThanOrEqual(1);

      const off = await agents.superAdmin.put(url).set("Origin", O).send({ enabled: false });
      expect(off.status).toBe(200);
      expect(await svc.practicalAiAvailable()).toBe(false);
      expect(await prisma.auditLog.count({ where: { action: "PRACTICAL_AI_GRADING_DISABLED" } })).toBeGreaterThanOrEqual(1);
      const r = await agents.student.post(`${base}/student/practical-assignments/${assignmentId}/submissions`).set("Origin", O).send({ fileName: "x.txt", dataUrl: txt(LONG) });
      expect(r.status).toBe(503);
      expect(r.body.error.message).toMatch(/غير متاح/);
      process.env.PRACTICAL_AI_PROVIDER = "mock";
    });
  });
});
