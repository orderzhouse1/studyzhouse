import type { PrismaClient } from "@prisma/client";
import { API_VERSION, apiBasePath } from "@studyhouse/shared";
import type { Express } from "express";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { applyIntegrationProcessEnv, ensureIntegrationDatabaseReady, hasIntegrationTestDatabase } from "../test/integrationEnv.js";
import { aiResult, createWorld, fixtureProvider, LONG, ORIGIN } from "../test/professionalFixture.js";

const suite = hasIntegrationTestDatabase() ? describe : describe.skip;

suite("Professional automatic qualification (TEST_DATABASE_URL)", () => {
  let prisma: PrismaClient;
  let w: Awaited<ReturnType<typeof createWorld>>;
  let q: typeof import("../services/qualification.service.js");
  let errors: typeof import("../services/practicalEvaluator.provider.js");
  const base = apiBasePath(API_VERSION);
  const status = async (studentId: string, courseId: string) => (await q.getQualification(studentId, courseId)).status;

  beforeAll(async () => {
    applyIntegrationProcessEnv();
    process.env.PRACTICAL_AI_PROVIDER = "mock";
    process.env.PRACTICAL_SUBMISSION_HOURLY_LIMIT = "500";
    delete process.env.QUALIFICATION_ALLOW_MOCK_EVIDENCE;
    delete process.env.ORDERZHOUSE_INTEGRATION_ENABLED;
    (await import("../config/env.js")).resetEnvCache();
    const app: Express = (await import("../app.js")).createApp();
    prisma = (await import("../lib/prisma.js")).prisma;
    await ensureIntegrationDatabaseReady(prisma);
    q = await import("../services/qualification.service.js");
    errors = await import("../services/practicalEvaluator.provider.js");
    w = await createWorld(app, prisma, base);
  });
  afterAll(async () => prisma?.$disconnect());

  describe("gating and the full automatic path", () => {
    it("lessons -> tasks -> final, in that order only, then QUALIFIED with exactly one event", async () => {
      const c = await w.course();
      const s = await w.student("path", c);
      expect(await status(s.id, c.id)).toBe("NOT_STARTED");
      expect((await w.startFinal(s, c)).status).toBe(403);

      await w.finishLessons(s, c);
      expect(await status(s.id, c.id)).toBe("IN_PROGRESS");
      const locked = await w.startFinal(s, c);
      expect(locked.status).toBe(403); // lessons done, tasks missing: the confirmed defect
      expect(locked.body.error.code).toBe("ASSESSMENT_LOCKED");

      expect((await w.submit(s, c.assignments[0]!.id, w.pass(81))).result).toBe("PASSED");
      expect((await w.submit(s, c.assignments[1]!.id, w.pass(80))).result).toBe("REVISION_REQUIRED"); // 80 is not > 80
      expect((await w.startFinal(s, c)).status).toBe(403);
      expect((await w.submit(s, c.assignments[1]!.id, w.pass(81))).result).toBe("PASSED");

      expect((await w.takeFinal(s, c, false)).status).toBe(200);
      expect(await status(s.id, c.id)).toBe("IN_PROGRESS");
      expect(await w.events(s.id, c.id, "QUALIFICATION_ACHIEVED")).toBe(0);
      expect((await w.takeFinal(s, c)).status).toBe(200);

      expect(await status(s.id, c.id)).toBe("QUALIFIED");
      expect((await prisma.enrollment.findUniqueOrThrow({ where: { id: s.enrollmentId } })).status).toBe("COMPLETED");
      expect(await w.events(s.id, c.id, "QUALIFICATION_ACHIEVED")).toBe(1); // recorded by the final itself
      await Promise.all([1, 2, 3, 4].map(() => q.syncAutomaticQualification(c.id)));
      expect(await w.events(s.id, c.id, "QUALIFICATION_ACHIEVED")).toBe(1);
    });

    it("an administrative final-access exception does not open a professional final", async () => {
      const c = await w.course();
      const s = await w.student("override", c);
      await prisma.enrollment.update({ where: { id: s.enrollmentId }, data: { finalAssessmentAccessOverrideAt: new Date() } });
      expect((await w.startFinal(s, c)).status).toBe(403);
    });

    it("everything done except one required lesson is not qualified", async () => {
      const c = await w.course();
      const s = await w.student("lesson", c);
      await w.qualify(s, c);
      expect(await status(s.id, c.id)).toBe("QUALIFIED");
      await prisma.lessonProgress.updateMany({ where: { enrollmentId: s.enrollmentId, lessonId: c.lessons[1]!.id }, data: { isCompleted: false } });
      expect(await status(s.id, c.id)).toBe("IN_PROGRESS");
    });

    it("an incompletely configured professional track fails closed", async () => {
      const noFinal = await w.course({ final: null });
      const pdfFinal = await w.course({ final: "PDF" });
      const manualTask = await w.course();
      await prisma.practicalAssignment.update({ where: { id: manualTask.assignments[0]!.id }, data: { aiEnabled: false } });
      const optionalOnly = await w.course();
      await prisma.practicalAssignment.updateMany({ where: { courseId: optionalOnly.id }, data: { isRequired: false } });
      const noLessons = await w.course();
      await prisma.lesson.updateMany({ where: { courseId: noLessons.id }, data: { isRequired: false } });
      const s = await w.student("config");
      const issues = async (id: string) => (await q.getQualification(s.id, id)).configurationIssues;
      expect(await issues(noFinal.id)).toEqual(["NO_AUTO_GRADED_FINAL"]);
      expect(await issues(pdfFinal.id)).toEqual(["NO_AUTO_GRADED_FINAL"]);
      expect(await issues(manualTask.id)).toEqual(["TASK_WITHOUT_AI_GRADING"]);
      expect(await issues(optionalOnly.id)).toEqual(["NO_REQUIRED_TASKS"]);
      expect(await issues(noLessons.id)).toEqual(["NO_REQUIRED_LESSONS"]);
      expect(await status(s.id, pdfFinal.id)).toBe("NOT_CONFIGURED");
    });

    it("policy versions change only when requirements change", async () => {
      const c = await w.course();
      const v = () => prisma.$transaction((tx) => q.ensurePolicyVersion(c.id, tx));
      expect(await v()).toBe(1);
      expect(await v()).toBe(1);
      await prisma.course.update({ where: { id: c.id }, data: { title: "renamed" } });
      expect(await v()).toBe(1);
      await prisma.assessment.update({ where: { id: c.final!.id }, data: { passingScore: 85 } });
      expect(await v()).toBe(2);
      await prisma.lesson.update({ where: { id: c.lessons[1]!.id }, data: { isRequired: false } });
      expect(await Promise.all([v(), v(), v()])).toEqual([3, 3, 3]);
    });
  });

  describe("enrollment validity", () => {
    it("revoking a completed professional enrollment removes qualification; restoring it brings it back", async () => {
      const c = await w.course();
      const s = await w.student("revoke", c);
      await w.qualify(s, c);
      const del = await w.adminAgent.delete(`${base}/admin/students/${s.id}/enrollments/${s.enrollmentId}`).set("Origin", ORIGIN);
      expect(del.status).toBe(200);
      expect(await status(s.id, c.id)).toBe("REVOKED");
      expect(await w.events(s.id, c.id, "QUALIFICATION_LOST")).toBe(1);
      expect((await s.agent.get(`${base}/student/courses/${c.id}/qualification`)).status).toBe(403);
      const again = await w.adminAgent.post(`${base}/admin/students/${s.id}/enrollments`).set("Origin", ORIGIN).send({ courseId: c.id });
      expect(again.status).toBe(200);
      expect(await status(s.id, c.id)).toBe("QUALIFIED");
      expect(await w.events(s.id, c.id, "QUALIFICATION_ACHIEVED")).toBe(2);
    });

    it("a revocation made without any hook is caught by reconciliation", async () => {
      const c = await w.course();
      const s = await w.student("reconcile", c);
      await w.qualify(s, c);
      await prisma.enrollment.update({ where: { id: s.enrollmentId }, data: { status: "REVOKED" } });
      await q.syncAutomaticQualificationSafe(c.id);
      expect(await w.events(s.id, c.id, "QUALIFICATION_LOST")).toBe(1);
    });

    it("passing the final early no longer blocks practical tasks", async () => {
      const c = await w.course({ professional: false, policy: { professionalTrack: false, requireFinalAssessment: true } });
      const s = await w.student("early", c);
      await w.finishLessons(s, c);
      expect((await w.takeFinal(s, c)).status).toBe(200); // ordinary course: tasks do not lock the final
      expect((await prisma.enrollment.findUniqueOrThrow({ where: { id: s.enrollmentId } })).status).toBe("COMPLETED");
      expect((await s.agent.get(`${base}/student/courses/${c.slug}/learn`)).status).toBe(200);
      for (const a of c.assignments) expect((await w.submit(s, a.id, fixtureProvider(() => aiResult(90)))).result).toBe("PASSED");
      expect(await status(s.id, c.id)).toBe("QUALIFIED");
    });

    it("a completed student of a course without tasks or policy keeps the existing behaviour", async () => {
      const c = await w.course({ policy: null, tasks: 0 });
      const s = await w.student("unrelated", c);
      await prisma.enrollment.update({ where: { id: s.enrollmentId }, data: { status: "COMPLETED" } });
      expect((await s.agent.get(`${base}/student/courses/${c.slug}/learn`)).status).toBe(403);
      const del = await w.adminAgent.delete(`${base}/admin/students/${s.id}/enrollments/${s.enrollmentId}`).set("Origin", ORIGIN);
      expect(del.status).toBe(400);
    });
  });

  describe("evidence", () => {
    it("mock evaluations never qualify unless a non-production environment opts in", async () => {
      const c = await w.course({ tasks: 1 });
      const s = await w.student("mock", c);
      await w.finishLessons(s, c);
      expect((await w.submit(s, c.assignments[0]!.id, fixtureProvider(() => aiResult(95), true))).result).toBe("PASSED");
      expect((await q.getQualification(s.id, c.id)).tasks[0]!.passed).toBe(false);
      expect((await w.startFinal(s, c)).status).toBe(403);
      process.env.QUALIFICATION_ALLOW_MOCK_EVIDENCE = "true";
      try {
        expect((await q.getQualification(s.id, c.id)).tasks[0]).toMatchObject({ passed: true, mockEvidence: true });
        process.env.NODE_ENV = "production";
        expect((await q.getQualification(s.id, c.id)).tasks[0]!.passed).toBe(false);
      } finally {
        process.env.NODE_ENV = "test";
        delete process.env.QUALIFICATION_ALLOW_MOCK_EVIDENCE;
      }
      // The mock pass does not trap the student: a real evaluation is still possible.
      expect((await w.submit(s, c.assignments[0]!.id, w.pass(90))).result).toBe("PASSED");
      expect((await q.getQualification(s.id, c.id)).tasks[0]).toMatchObject({ passed: true, mockEvidence: false });
      expect((await w.submit(s, c.assignments[0]!.id, w.pass(90))).http.body.error.code).toBe("ALREADY_PASSED");
    });

    it("mock evidence is excluded in ordinary courses too", async () => {
      const c = await w.course({ tasks: 1, professional: false, policy: { professionalTrack: false } });
      const s = await w.student("mock-ordinary", c);
      await w.submit(s, c.assignments[0]!.id, fixtureProvider(() => aiResult(95), true));
      expect(await status(s.id, c.id)).toBe("IN_PROGRESS");
    });

    it("an administrator marking the final as passed is not professional evidence", async () => {
      const c = await w.course({ tasks: 1 });
      const s = await w.student("final-override", c);
      await w.finishLessons(s, c);
      await w.submit(s, c.assignments[0]!.id, w.pass());
      expect((await w.takeFinal(s, c, false)).status).toBe(200);
      const attempt = await prisma.assessmentAttempt.findFirstOrThrow({ where: { studentId: s.id, courseId: c.id } });
      const r = await w.adminAgent.post(`${base}/admin/assessment-attempts/${attempt.id}/override`).set("Origin", ORIGIN).send({ action: "MARK_PASSED", reason: "اختبار الاستثناء الإداري" });
      expect(r.status).toBe(200);
      expect(await status(s.id, c.id)).toBe("IN_PROGRESS");
      expect((await w.takeFinal(s, c)).status).toBe(200);
      expect(await status(s.id, c.id)).toBe("QUALIFIED");
    });

    it("staff cannot upgrade a professional task to passed, but may still lower one", async () => {
      const c = await w.course({ tasks: 1 });
      const s = await w.student("review", c);
      const a = await w.submit(s, c.assignments[0]!.id, w.pass(50));
      const review = (newScore: number, id: string) => w.adminAgent.post(`${base}/admin/learning/practical-submissions/${id}/review`).set("Origin", ORIGIN).send({ newScore, reason: "مراجعة لغرض الاختبار" });
      expect((await review(95, a.submissionId!)).body.error.code).toBe("PROFESSIONAL_AUTOMATIC_ONLY");
      const b = await w.submit(s, c.assignments[0]!.id, w.pass(95));
      expect((await review(10, b.submissionId!)).status).toBe(200);
      expect((await q.getQualification(s.id, c.id)).tasks[0]!.passed).toBe(false);
    });
  });

  describe("provider failures and uncertain results (professional)", () => {
    const cycle = async (submissionId: string, p: ReturnType<typeof fixtureProvider>, times: number) => {
      let last = "";
      for (let i = 0; i < times; i++) last = await w.run1(submissionId, p);
      return last;
    };
    const row = (id: string) => prisma.practicalSubmission.findUniqueOrThrow({ where: { id }, include: { job: true, evaluations: true } });

    it("outages retry automatically for a long time, then recover without losing the attempt", async () => {
      const c = await w.course({ tasks: 1 });
      const s = await w.student("outage", c);
      const down = fixtureProvider(() => { throw new errors.ProviderTransientError("down"); });
      const { submissionId } = await w.submit(s, c.assignments[0]!.id, down);
      expect(await cycle(submissionId!, down, 6)).toBe("retry");
      const mid = await row(submissionId!);
      expect(mid.status).toBe("QUEUED");
      expect(mid.job!.runAfter.getTime()).toBeGreaterThan(Date.now() + 50 * 60_000);
      expect(await w.run1(submissionId!, w.pass(90))).toBe("PASSED");
      const t = (await q.getQualification(s.id, c.id)).tasks[0]!;
      expect(t).toMatchObject({ passed: true, attempts: 1 });
    });

    it("a permanent provider error ends recoverable; the same file is evaluated again", async () => {
      const c = await w.course({ tasks: 1 });
      const s = await w.student("permanent", c);
      const bad = fixtureProvider(() => { throw new errors.ProviderPermanentError("bad key", "AUTH"); });
      const text = `ملف ثابت${LONG}`;
      const { submissionId } = await w.submit(s, c.assignments[0]!.id, bad, text);
      await prisma.evaluationJob.update({ where: { submissionId: submissionId! }, data: { attempts: 27 } });
      expect(await w.run1(submissionId!, bad)).toBe("PROCESSING_FAILED");
      expect((await q.getQualification(s.id, c.id)).tasks[0]!.attempts).toBe(0);
      const again = await w.submit(s, c.assignments[0]!.id, w.pass(90), text);
      expect(again.http.body.data).toMatchObject({ submissionId, requeued: true });
      expect(again.result).toBe("PASSED");
    });

    it.each([
      ["high uncertainty with a passing score", aiResult(99, { uncertainty: "high" })],
      ["needs_manual_review", aiResult(99, { evaluation_status: "needs_manual_review" })],
      ["off-topic but passing score", aiResult(99, { evaluation_status: "off_topic" })],
      ["invalid structure", { nope: true }],
    ])("%s is re-evaluated, never passed and never sent to a human", async (_n, raw) => {
      const c = await w.course({ tasks: 1 });
      const s = await w.student("uncertain", c);
      const p = fixtureProvider(() => raw);
      const { submissionId, result } = await w.submit(s, c.assignments[0]!.id, p);
      expect(result).toBe("retry");
      expect(await cycle(submissionId!, p, 3)).toBe("PROCESSING_FAILED");
      const r = await row(submissionId!);
      expect(r.evaluations).toHaveLength(0);
      expect(r.finalScore).toBeNull();
      expect((await q.getQualification(s.id, c.id)).tasks[0]).toMatchObject({ passed: false, attempts: 0 });
    });

    it("an unusable or refused document asks for a new file and keeps the attempt", async () => {
      const c = await w.course({ tasks: 1 });
      await prisma.practicalAssignment.update({ where: { id: c.assignments[0]!.id }, data: { maxAttempts: 1 } });
      const s = await w.student("unreadable", c);
      expect((await w.submit(s, c.assignments[0]!.id, fixtureProvider(() => aiResult(0, { evaluation_status: "unreadable_or_empty" })))).result).toBe("RESUBMISSION_REQUIRED");
      expect((await w.submit(s, c.assignments[0]!.id, fixtureProvider(() => { throw new errors.ProviderPermanentError("refused", "MODEL_REFUSAL"); }))).result).toBe("RESUBMISSION_REQUIRED");
      const list = await s.agent.get(`${base}/student/lessons/${c.lessons[0]!.id}/practical-assignments`);
      expect(list.body.data.items[0]).toMatchObject({ attemptsUsed: 0, passed: false });
      expect(list.body.data.items[0].attempts.every((a: { evaluation: unknown }) => a.evaluation === null)).toBe(true);
      expect((await w.submit(s, c.assignments[0]!.id, w.pass(90))).result).toBe("PASSED");
    });

    it("an off-topic document with a low score is an ordinary revision", async () => {
      const c = await w.course({ tasks: 1 });
      const s = await w.student("offtopic", c);
      expect((await w.submit(s, c.assignments[0]!.id, fixtureProvider(() => aiResult(5, { evaluation_status: "off_topic" })))).result).toBe("REVISION_REQUIRED");
    });
  });

  describe("ordinary courses keep manual review and PDF finals", () => {
    it("uncertain results still go to a human, whose approval counts", async () => {
      const c = await w.course({ tasks: 1, professional: false, policy: { professionalTrack: false } });
      const s = await w.student("manual", c);
      const a = await w.submit(s, c.assignments[0]!.id, fixtureProvider(() => aiResult(60, { uncertainty: "high" })));
      expect(a.result).toBe("MANUAL_REVIEW_REQUIRED");
      expect(await status(s.id, c.id)).toBe("MANUAL_REVIEW_REQUIRED");
      expect((await w.adminAgent.post(`${base}/admin/learning/practical-submissions/${a.submissionId}/review`).set("Origin", ORIGIN).send({ newScore: 90, reason: "مراجعة بشرية معتمدة" })).status).toBe(200);
      expect(await status(s.id, c.id)).toBe("QUALIFIED");
    });

    it("an old open manual review does not block a later valid pass", async () => {
      const c = await w.course({ tasks: 1, professional: false, policy: { professionalTrack: false } });
      const s = await w.student("old-manual", c);
      await w.submit(s, c.assignments[0]!.id, fixtureProvider(() => aiResult(60, { uncertainty: "high" })));
      expect((await w.submit(s, c.assignments[0]!.id, w.pass(90))).result).toBe("PASSED");
      expect(await status(s.id, c.id)).toBe("QUALIFIED");
      expect(await w.events(s.id, c.id, "QUALIFICATION_ACHIEVED")).toBe(1);
    });

    it("a PDF final reviewed as passed satisfies the policy and records the event, without touching enrollment", async () => {
      const c = await w.course({ tasks: 1, final: "PDF", professional: false, policy: { professionalTrack: false, requireFinalAssessment: true } });
      const s = await w.student("pdf", c);
      await w.submit(s, c.assignments[0]!.id, w.pass(90));
      expect(await status(s.id, c.id)).toBe("IN_PROGRESS");
      const sub = await prisma.assessmentSubmission.create({ data: { assessmentId: c.final!.id, courseId: c.id, studentId: s.id, enrollmentId: s.enrollmentId } as never });
      const review = (reviewStatus: string) => w.adminAgent.patch(`${base}/super-admin/assessment-submissions/${sub.id}/review`).set("Origin", ORIGIN).send({ reviewStatus, reviewerNotes: "تمت المراجعة" });
      expect((await review("PASSED")).status).toBe(200);
      expect(await status(s.id, c.id)).toBe("QUALIFIED");
      expect(await w.events(s.id, c.id, "QUALIFICATION_ACHIEVED")).toBe(1);
      expect((await prisma.enrollment.findUniqueOrThrow({ where: { id: s.enrollmentId } })).status).toBe("ACTIVE");
      expect((await review("FAILED")).status).toBe(200);
      expect(await status(s.id, c.id)).toBe("IN_PROGRESS");
    });

    it("an older admin client that does not know the new switches cannot reset them", async () => {
      const c = await w.course();
      const r = await w.adminAgent.put(`${base}/admin/learning/courses/${c.id}/qualification-policy`).set("Origin", ORIGIN).send({ enabled: true, requireAllRequiredTasks: true, requireLessonQuizzesPassed: false, requireFinalAssessment: false, minAverageScore: null });
      expect(r.status).toBe(200);
      expect((await prisma.courseQualificationPolicy.findUniqueOrThrow({ where: { courseId: c.id } })).professionalTrack).toBe(true);
    });
  });
});
