import { randomBytes } from "node:crypto";

import type { PrismaClient } from "@prisma/client";
import argon2 from "argon2";
import type { Express } from "express";
import request from "supertest";

import type { PracticalEvaluatorProvider, ProviderOutput } from "../services/practicalEvaluator.provider.js";

export const ORIGIN = "http://localhost:3000";
export const PASSWORD = "ProfessionalTrack123!";
export const LONG = " هذا نص تجريبي طويل بما يكفي ليُعد حلًا مقروءًا للمهمة العملية ضمن بيئة الاختبار المعزولة، ويحتوي على جمل متعددة مفهومة.".repeat(3);
const RUBRIC = [{ key: "quality", title: "الجودة", description: "", satisfactory: "", maxPoints: 100 }];

export function aiResult(score: number, over: Record<string, unknown> = {}) {
  return {
    evaluation_status: "evaluated",
    criteria: [{ criterion_id: "quality", earned_points: score, feedback: "ملاحظة", lost_points_reason: score === 100 ? "لا خصم" : "نقص", evidence: [] }],
    strengths: [], issues: [], missing_requirements: [], improvement_suggestions: [],
    overall_feedback: "ملاحظة عامة", uncertainty: "low", ...over,
  };
}

/** Deterministic fixture. `isMock: false` imitates the shape of a real provider result; no AI is ever called. */
export function fixtureProvider(respond: () => unknown, isMock = false): PracticalEvaluatorProvider {
  return {
    name: "mock-fixture",
    evaluate: async (): Promise<ProviderOutput> => ({ raw: respond(), provider: "fixture", model: "fixture", isMock, durationMs: 1 }),
  };
}

export async function createWorld(app: Express, prisma: PrismaClient, base: string) {
  const run = randomBytes(5).toString("hex");
  const passwordHash = await argon2.hash(PASSWORD);
  const user = (name: string, role: "STUDENT" | "ADMIN" | "SUPER_ADMIN") =>
    prisma.user.create({ data: { email: `${name}-${run}@studyhouse-integration.test`, fullName: name, passwordHash, role, status: "ACTIVE" } });
  const admin = await user("superadmin", "SUPER_ADMIN");
  const category = await prisma.category.create({ data: { name: `cat-${run}`, slug: `cat-${run}` } });
  let n = 0;

  async function login(email: string) {
    const agent = request.agent(app);
    const r = await agent.post(`${base}/auth/login`).set("Origin", ORIGIN).send({ email, password: PASSWORD });
    if (r.status !== 200) throw new Error(`login failed ${r.status}`);
    return agent;
  }

  const adminAgent = await login(admin.email);

  /** Course with 2 required lessons, `tasks` required tasks and an auto-graded final (1 question, 80%). */
  async function course(opts: { professional?: boolean; policy?: Record<string, unknown> | null; tasks?: number; final?: "QUIZ" | "PDF" | null; maxAttempts?: number; approve?: boolean } = {}) {
    const { professional = true, tasks = 2, final = "QUIZ", maxAttempts = 3 } = opts;
    const slug = `c-${run}-${++n}`;
    const c = await prisma.course.create({ data: { title: `Course ${n}`, slug, description: "d", pricingType: "FREE", status: "PUBLISHED", categoryId: category.id, createdById: admin.id } });
    const section = await prisma.courseSection.create({ data: { courseId: c.id, title: "S", sortOrder: 0 } });
    const lessons = [];
    for (const i of [0, 1]) lessons.push(await prisma.lesson.create({ data: { courseId: c.id, sectionId: section.id, title: `L${i}`, status: "PUBLISHED", sortOrder: i, isRequired: true, youtubeVideoId: `vid${run}${i}`.slice(0, 11), durationSeconds: 60 } as never }));
    const assignments: { id: string; versionId: string }[] = [];
    for (let i = 0; i < tasks; i++) {
      const a = await prisma.practicalAssignment.create({ data: { courseId: c.id, lessonId: lessons[0]!.id, title: `Task ${i}`, instructions: "اكتب", status: "PUBLISHED", modelAnswerText: "إجابة", sortOrder: i } });
      const v = await prisma.practicalAssignmentVersion.create({ data: { assignmentId: a.id, version: 1, instructions: "اكتب", modelAnswerText: "إجابة", rubricJson: RUBRIC, passThreshold: 80 } });
      await prisma.practicalAssignment.update({ where: { id: a.id }, data: { publishedVersionId: v.id } });
      assignments.push({ id: a.id, versionId: v.id });
    }
    const finalRow = final
      ? await prisma.assessment.create({
          data: {
            courseId: c.id, scope: "COURSE_FINAL", deliveryMode: final === "QUIZ" ? "QUIZ" : "PDF_ASSIGNMENT", title: "Final", isEnabled: true, passingScore: 80, maxAttempts, allowAnswerReview: false,
            ...(final === "QUIZ" ? { questions: { create: [{ questionText: "س", questionType: "TRUE_FALSE", choices: { create: [{ choiceText: "صح", isCorrect: true, sortOrder: 0 }, { choiceText: "خطأ", isCorrect: false, sortOrder: 1 }] } }] } } : {}),
          },
          include: { questions: { include: { choices: true } } },
        })
      : null;
    if (opts.policy !== null) await prisma.courseQualificationPolicy.create({ data: { courseId: c.id, enabled: true, professionalTrack: professional, ...opts.policy } });
    if (opts.approve ?? (professional && opts.policy !== null && tasks > 0 && final === "QUIZ")) await approve(c.id);
    return { id: c.id, slug, lessons, assignments, final: finalRow };
  }
  async function approve(courseId: string): Promise<number> {
    const r = await adminAgent.post(`${base}/super-admin/courses/${courseId}/qualification-policy/approve`).set("Origin", ORIGIN).send({ note: "اعتماد لأغراض الاختبار" });
    if (r.status !== 200) throw new Error(`approve ${r.status} ${JSON.stringify(r.body)}`);
    return r.body.data.approvedVersion as number;
  }
  type Course = Awaited<ReturnType<typeof course>>;

  async function student(name: string, enrollIn?: Course) {
    const u = await user(`${name}-${++n}`, "STUDENT");
    const agent = await login(u.email);
    const enrollment = enrollIn ? await prisma.enrollment.create({ data: { studentId: u.id, courseId: enrollIn.id, source: "MANUAL_ADMIN", status: "ACTIVE" } }) : null;
    return { id: u.id, email: u.email, agent, enrollmentId: enrollment?.id ?? "" };
  }
  type Student = Awaited<ReturnType<typeof student>>;

  const { claimNextJob, processJob } = await import("../services/practicalAssignment.service.js");
  /** Submit through the API, then process that student's job with the given fixture provider. */
  async function submit(s: Student, assignmentId: string, provider: PracticalEvaluatorProvider, text = `${randomBytes(6).toString("hex")}${LONG}`) {
    const r = await s.agent.post(`${base}/student/practical-assignments/${assignmentId}/submissions`).set("Origin", ORIGIN).send({ fileName: "a.txt", dataUrl: `data:text/plain;base64,${Buffer.from(text).toString("base64")}` });
    if (r.status !== 201) return { http: r, result: null as string | null, submissionId: null as string | null };
    const submissionId = r.body.data.submissionId as string;
    return { http: r, submissionId, result: await run1(submissionId, provider) };
  }
  async function run1(submissionId: string, provider: PracticalEvaluatorProvider) {
    await prisma.evaluationJob.updateMany({ where: { submissionId: { not: submissionId }, status: "QUEUED" }, data: { runAfter: new Date(Date.now() + 86_400_000) } });
    await prisma.evaluationJob.updateMany({ where: { submissionId, status: "QUEUED" }, data: { runAfter: new Date(0) } });
    const job = await claimNextJob("fixture-worker");
    if (!job || job.submissionId !== submissionId) return "no-job";
    return processJob(job, provider, "fixture-worker");
  }
  const pass = (score = 90) => fixtureProvider(() => aiResult(score));
  /** Playback telemetry exactly as the web player sends it. */
  const watch = (s: Student, l: { id: string; youtubeVideoId: string | null }, over: Record<string, unknown> = {}) =>
    s.agent.post(`${base}/student/telemetry/playback`).set("Origin", ORIGIN).send({
      lessonId: l.id, sessionId: `ses_${randomBytes(6).toString("hex")}`, videoId: l.youtubeVideoId, playerDuration: 60, events: [],
      segments: [{ segmentId: `seg_${randomBytes(6).toString("hex")}`, start: 0, end: 60, rate: 1, wallClockSeconds: 60, hidden: false, ...over }],
    });
  async function finishLessons(s: Student, c: Course) {
    for (const l of c.lessons) {
      const t = await watch(s, l);
      if (t.status >= 300) throw new Error(`telemetry ${t.status} ${JSON.stringify(t.body)}`);
      const r = await s.agent.post(`${base}/student/lessons/${l.id}/complete`).set("Origin", ORIGIN);
      if (r.status !== 200) throw new Error(`complete ${r.status} ${JSON.stringify(r.body)}`);
    }
  }
  const startFinal = (s: Student, c: Course) => s.agent.post(`${base}/student/assessments/${c.final!.id}/start`).set("Origin", ORIGIN).send({});
  async function takeFinal(s: Student, c: Course, correct = true) {
    const start = await startFinal(s, c);
    if (start.status >= 300) return start;
    const attemptId = start.body.data.attemptId ?? start.body.data.attempt?.id ?? start.body.data.attempt?.attemptId;
    const q = c.final!.questions[0]!;
    return s.agent.post(`${base}/student/assessment-attempts/${attemptId}/submit`).set("Origin", ORIGIN).send({ answers: [{ questionId: q.id, selectedChoiceIds: [q.choices.find((x) => x.isCorrect === correct)!.id] }] });
  }
  async function qualify(s: Student, c: Course) {
    await finishLessons(s, c);
    for (const a of c.assignments) await submit(s, a.id, pass());
    const r = await takeFinal(s, c);
    if (r.status >= 300) throw new Error(`final ${r.status} ${JSON.stringify(r.body)}`);
  }
  const events = (studentId: string, courseId: string, type: string) => prisma.learningEvent.count({ where: { studentId, courseId, type } });
  return { admin, adminAgent, course, approve, student, watch, submit, run1, pass, finishLessons, startFinal, takeFinal, qualify, events };
}
