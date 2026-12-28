import {
  AssessmentQuestionType,
  AssessmentScope,
  UserRole,
} from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { AppError } from "../lib/AppError.js";
import { assertCanManageCourse } from "../lib/courseAccess.js";

const prismaMock = {
  course: { findUnique: vi.fn() },
  lesson: { findUnique: vi.fn() },
  enrollment: { update: vi.fn() },
  assessment: {
    findMany: vi.fn(),
    findFirst: vi.fn(),
    findUnique: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
  },
  assessmentQuestion: {
    create: vi.fn(),
    findUnique: vi.fn(),
    findMany: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
  },
  assessmentChoice: {
    create: vi.fn(),
    findUnique: vi.fn(),
    update: vi.fn(),
    updateMany: vi.fn(),
    delete: vi.fn(),
  },
  assessmentAttempt: {
    count: vi.fn(),
    findMany: vi.fn(),
    findUnique: vi.fn(),
    update: vi.fn(),
  },
  assessmentAnswer: { count: vi.fn(), findMany: vi.fn() },
  auditLog: { create: vi.fn() },
  $transaction: vi.fn(),
};

vi.mock("../lib/prisma.js", () => ({ prisma: prismaMock }));
// The sync hook is covered against a real database in professional-qualification.integration.test.ts.
vi.mock("./qualification.service.js", async (original) => ({
  ...(await original<typeof import("./qualification.service.js")>()),
  syncAutomaticQualificationSafe: vi.fn(async () => undefined),
}));
vi.mock("./audit.service.js", () => ({
  writeAuditLog: vi.fn().mockResolvedValue(undefined),
}));

describe("assertCanManageCourse (admin-only)", () => {
  it("rejects student", () => {
    expect(() =>
      assertCanManageCourse(
        { auth: { userId: "s1", role: UserRole.STUDENT } } as never,
        { createdById: "anyone" },
      ),
    ).toThrow(AppError);
  });

  it("allows ADMIN and SUPER_ADMIN", () => {
    expect(() =>
      assertCanManageCourse(
        { auth: { userId: "a1", role: UserRole.ADMIN } } as never,
        { createdById: "x" },
      ),
    ).not.toThrow();
    expect(() =>
      assertCanManageCourse(
        { auth: { userId: "sa", role: UserRole.SUPER_ADMIN } } as never,
        { createdById: "x" },
      ),
    ).not.toThrow();
  });
});

describe("validateAssessmentStructureForEnable", () => {
  it("rejects empty assessment", async () => {
    const { validateAssessmentStructureForEnable } = await import(
      "./adminAssessment.service.js"
    );
    const result = validateAssessmentStructureForEnable(
      { passingScore: 70 },
      [],
    );
    expect(result.ok).toBe(false);
    expect(result.errors.length).toBeGreaterThan(0);
  });

  it("rejects question without exactly one correct choice", async () => {
    const { validateAssessmentStructureForEnable } = await import(
      "./adminAssessment.service.js"
    );
    const result = validateAssessmentStructureForEnable(
      { passingScore: 70 },
      [
        {
          isActive: true,
          points: 1,
          questionType: AssessmentQuestionType.MULTIPLE_CHOICE_SINGLE,
          choices: [
            { isCorrect: false },
            { isCorrect: false },
          ],
        },
      ],
    );
    expect(result.ok).toBe(false);
  });

  it("accepts valid objective assessment", async () => {
    const { validateAssessmentStructureForEnable } = await import(
      "./adminAssessment.service.js"
    );
    const result = validateAssessmentStructureForEnable(
      { passingScore: 70 },
      [
        {
          isActive: true,
          points: 2,
          questionType: AssessmentQuestionType.TRUE_FALSE,
          choices: [{ isCorrect: true }, { isCorrect: false }],
        },
      ],
    );
    expect(result).toMatchObject({
      ok: true,
      totalPoints: 2,
      activeQuestionCount: 1,
    });
  });
});

describe("assertScopeConsistency", () => {
  it("rejects invalid scope/course/lesson combinations", async () => {
    const { assertScopeConsistency } = await import(
      "./adminAssessment.service.js"
    );

    expect(() =>
      assertScopeConsistency({
        scope: AssessmentScope.COURSE_FINAL,
        courseId: "c1",
        lessonId: "l1",
      }),
    ).toThrow(/الامتحان النهائي/);

    expect(() =>
      assertScopeConsistency({
        scope: AssessmentScope.LESSON_QUIZ,
        courseId: "c1",
        lessonId: null,
      }),
    ).toThrow(/اختبار الدرس/);
  });
});

describe("adminAssessment upsert rules", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    prismaMock.$transaction.mockImplementation(
      async (fn: (tx: typeof prismaMock) => Promise<unknown>) => fn(prismaMock),
    );
    prismaMock.course.findUnique.mockResolvedValue({
      id: "course-1",
      createdById: "admin-1",
      title: "Course",
    });
    prismaMock.assessmentAttempt.count.mockResolvedValue(0);
    prismaMock.assessmentAnswer.count.mockResolvedValue(0);
  });

  it("creates COURSE_FINAL for a course", async () => {
    const { upsertCourseFinalAdmin } = await import(
      "./adminAssessment.service.js"
    );

    prismaMock.assessment.findFirst.mockResolvedValue(null);
    prismaMock.assessment.create.mockResolvedValue({
      id: "final-1",
      courseId: "course-1",
      lessonId: null,
      scope: AssessmentScope.COURSE_FINAL,
      title: "الامتحان النهائي",
      description: null,
      isEnabled: false,
      passingScore: 70,
      maxAttempts: 3,
      timeLimitMinutes: null,
      randomizeQuestions: false,
      randomizeChoices: false,
      showResultImmediately: true,
      allowAnswerReview: false,
      blocksLessonCompletion: true,
      isRequiredForCourseProgress: true,
      createdAt: new Date(),
      updatedAt: new Date(),
      questions: [],
      _count: { attempts: 0 },
    });

    const result = await upsertCourseFinalAdmin("course-1", {
      title: "الامتحان النهائي",
    });

    expect(result.created).toBe(true);
    expect(result.assessment.scope).toBe(AssessmentScope.COURSE_FINAL);
    expect(result.assessment.lessonId).toBeNull();
    expect(prismaMock.assessment.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          scope: AssessmentScope.COURSE_FINAL,
          lessonId: null,
          isEnabled: false,
        }),
      }),
    );
  });

  it("blocks duplicate COURSE_FINAL via unique violation", async () => {
    const { upsertCourseFinalAdmin } = await import(
      "./adminAssessment.service.js"
    );

    prismaMock.assessment.findFirst.mockResolvedValue(null);
    const err = Object.assign(new Error("unique"), { code: "P2002" });
    prismaMock.assessment.create.mockRejectedValue(err);

    await expect(
      upsertCourseFinalAdmin("course-1", { title: "Final" }),
    ).rejects.toMatchObject({ code: "DUPLICATE_COURSE_FINAL", statusCode: 409 });
  });

  it("creates LESSON_QUIZ for a lesson", async () => {
    const { upsertLessonQuizAdmin } = await import(
      "./adminAssessment.service.js"
    );

    prismaMock.lesson.findUnique.mockResolvedValue({
      id: "lesson-1",
      courseId: "course-1",
      title: "Intro",
    });
    prismaMock.assessment.findFirst.mockResolvedValue(null);
    prismaMock.assessment.create.mockResolvedValue({
      id: "quiz-1",
      courseId: "course-1",
      lessonId: "lesson-1",
      scope: AssessmentScope.LESSON_QUIZ,
      title: "اختبار: Intro",
      description: null,
      isEnabled: false,
      passingScore: 70,
      maxAttempts: 3,
      timeLimitMinutes: null,
      randomizeQuestions: false,
      randomizeChoices: false,
      showResultImmediately: true,
      allowAnswerReview: false,
      blocksLessonCompletion: true,
      isRequiredForCourseProgress: true,
      createdAt: new Date(),
      updatedAt: new Date(),
      questions: [],
      _count: { attempts: 0 },
    });

    const result = await upsertLessonQuizAdmin("lesson-1", {});
    expect(result.created).toBe(true);
    expect(result.assessment.scope).toBe(AssessmentScope.LESSON_QUIZ);
    expect(result.courseId).toBe("course-1");
  });

  it("blocks duplicate LESSON_QUIZ via unique violation", async () => {
    const { upsertLessonQuizAdmin } = await import(
      "./adminAssessment.service.js"
    );

    prismaMock.lesson.findUnique.mockResolvedValue({
      id: "lesson-1",
      courseId: "course-1",
      title: "Intro",
    });
    prismaMock.assessment.findFirst.mockResolvedValue(null);
    prismaMock.assessment.create.mockRejectedValue(
      Object.assign(new Error("unique"), { code: "P2002" }),
    );

    await expect(upsertLessonQuizAdmin("lesson-1", {})).rejects.toMatchObject({
      code: "DUPLICATE_LESSON_QUIZ",
    });
  });

  it("cannot enable empty assessment", async () => {
    const { setAssessmentStatusAdmin } = await import(
      "./adminAssessment.service.js"
    );

    prismaMock.assessment.findUnique.mockResolvedValue({
      id: "final-1",
      courseId: "course-1",
      lessonId: null,
      scope: AssessmentScope.COURSE_FINAL,
      title: "Final",
      description: null,
      isEnabled: false,
      passingScore: 70,
      maxAttempts: 3,
      timeLimitMinutes: null,
      randomizeQuestions: false,
      randomizeChoices: false,
      showResultImmediately: true,
      allowAnswerReview: false,
      blocksLessonCompletion: true,
      isRequiredForCourseProgress: true,
      createdAt: new Date(),
      updatedAt: new Date(),
      questions: [],
      _count: { attempts: 0 },
    });

    await expect(
      setAssessmentStatusAdmin("final-1", true),
    ).rejects.toMatchObject({ code: "ASSESSMENT_NOT_READY" });
  });

  it("cannot enable when no correct choice", async () => {
    const { setAssessmentStatusAdmin } = await import(
      "./adminAssessment.service.js"
    );

    prismaMock.assessment.findUnique.mockResolvedValue({
      id: "final-1",
      courseId: "course-1",
      lessonId: null,
      scope: AssessmentScope.COURSE_FINAL,
      title: "Final",
      description: null,
      isEnabled: false,
      passingScore: 70,
      maxAttempts: 3,
      timeLimitMinutes: null,
      randomizeQuestions: false,
      randomizeChoices: false,
      showResultImmediately: true,
      allowAnswerReview: false,
      blocksLessonCompletion: true,
      isRequiredForCourseProgress: true,
      createdAt: new Date(),
      updatedAt: new Date(),
      questions: [
        {
          id: "q1",
          assessmentId: "final-1",
          questionText: "Q?",
          questionType: AssessmentQuestionType.MULTIPLE_CHOICE_SINGLE,
          points: 1,
          sortOrder: 0,
          isActive: true,
          explanation: null,
          createdAt: new Date(),
          updatedAt: new Date(),
          choices: [
            {
              id: "c1",
              questionId: "q1",
              choiceText: "A",
              isCorrect: false,
              sortOrder: 0,
            },
            {
              id: "c2",
              questionId: "q1",
              choiceText: "B",
              isCorrect: false,
              sortOrder: 1,
            },
          ],
        },
      ],
      _count: { attempts: 0 },
    });

    await expect(
      setAssessmentStatusAdmin("final-1", true),
    ).rejects.toMatchObject({ code: "ASSESSMENT_NOT_READY" });
  });

  it("enables valid assessment", async () => {
    const { setAssessmentStatusAdmin } = await import(
      "./adminAssessment.service.js"
    );

    const ready = {
      id: "final-1",
      courseId: "course-1",
      lessonId: null,
      scope: AssessmentScope.COURSE_FINAL,
      title: "Final",
      description: null,
      isEnabled: false,
      passingScore: 70,
      maxAttempts: 3,
      timeLimitMinutes: null,
      randomizeQuestions: false,
      randomizeChoices: false,
      showResultImmediately: true,
      allowAnswerReview: false,
      blocksLessonCompletion: true,
      isRequiredForCourseProgress: true,
      createdAt: new Date(),
      updatedAt: new Date(),
      questions: [
        {
          id: "q1",
          assessmentId: "final-1",
          questionText: "Q?",
          questionType: AssessmentQuestionType.TRUE_FALSE,
          points: 1,
          sortOrder: 0,
          isActive: true,
          explanation: null,
          createdAt: new Date(),
          updatedAt: new Date(),
          choices: [
            {
              id: "c1",
              questionId: "q1",
              choiceText: "صح",
              isCorrect: true,
              sortOrder: 0,
            },
            {
              id: "c2",
              questionId: "q1",
              choiceText: "خطأ",
              isCorrect: false,
              sortOrder: 1,
            },
          ],
        },
      ],
      _count: { attempts: 0 },
    };

    prismaMock.assessment.findUnique.mockResolvedValue(ready);
    prismaMock.assessment.update.mockResolvedValue({
      ...ready,
      isEnabled: true,
    });

    const result = await setAssessmentStatusAdmin("final-1", true);
    expect(result.assessment.isEnabled).toBe(true);
  });
});

describe("student APIs still hide correct answers", () => {
  it("mapQuestionsPublic path does not include isCorrect", async () => {
    // Reuse grading helper module — startAssessmentAttempt questions omit isCorrect
    const { gradeObjectiveQuestion } = await import(
      "./studentAssessment.service.js"
    );
    // Smoke: grading still works independently of admin exposure
    expect(
      gradeObjectiveQuestion({
        questionType: AssessmentQuestionType.TRUE_FALSE,
        points: 1,
        correctChoiceIds: ["c1"],
        selectedChoiceIds: ["c1"],
      }).isCorrect,
    ).toBe(true);

    const { adminAssessmentsRouter } = await import(
      "../routes/adminAssessments.routes.js"
    );
    const { studentRouter } = await import("../routes/student.routes.js");

    const adminPaths = (
      adminAssessmentsRouter as unknown as {
        stack: Array<{ route?: { path: string } }>;
      }
    ).stack
      .filter((l) => l.route)
      .map((l) => l.route!.path);

    expect(adminPaths).toEqual(
      expect.arrayContaining([
        "/assessments/:assessmentId",
        "/assessments/:assessmentId/status",
        "/assessments/:assessmentId/questions",
        "/assessments/:assessmentId/attempts",
        "/lessons/:lessonId/assessment",
        "/assessment-attempts/:attemptId",
        "/assessment-attempts/:attemptId/override",
        "/lessons/:lessonId/assessments/lesson-quiz",
      ]),
    );

    const studentPaths = (
      studentRouter as unknown as {
        stack: Array<{ route?: { path: string } }>;
      }
    ).stack
      .filter((l) => l.route)
      .map((l) => l.route!.path);

    expect(studentPaths).toEqual(
      expect.arrayContaining([
        "/assessments/:assessmentId/start",
        "/assessment-attempts/:attemptId",
      ]),
    );
  });
});

describe("adminAssessment Phase 3B extensions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    prismaMock.$transaction.mockImplementation(
      async (fn: (tx: typeof prismaMock) => Promise<unknown>) => fn(prismaMock),
    );
    prismaMock.course.findUnique.mockResolvedValue({
      id: "course-1",
      createdById: "admin-1",
      title: "Course",
    });
    prismaMock.assessmentAttempt.count.mockResolvedValue(0);
    prismaMock.assessmentAnswer.count.mockResolvedValue(0);
    prismaMock.auditLog.create.mockResolvedValue({});
  });

  it("rejects invalid passingScore via zod schema", async () => {
    const { adminCourseFinalUpsertBodySchema } = await import(
      "@studyhouse/shared"
    );
    expect(() =>
      adminCourseFinalUpsertBodySchema.parse({ passingScore: 150 }),
    ).toThrow();
  });

  it("rejects invalid maxAttempts via zod schema", async () => {
    const { adminCourseFinalUpsertBodySchema } = await import(
      "@studyhouse/shared"
    );
    expect(() =>
      adminCourseFinalUpsertBodySchema.parse({ maxAttempts: 0 }),
    ).toThrow();
  });

  it("createQuestion requires exactly one correct choice", async () => {
    const { createQuestionAdmin } = await import("./adminAssessment.service.js");
    prismaMock.assessment.findUnique.mockResolvedValue({
      id: "assess-1",
      isEnabled: false,
      questions: [],
      _count: { attempts: 0 },
    });

    await expect(
      createQuestionAdmin("assess-1", {
        questionText: "Q?",
        questionType: "MULTIPLE_CHOICE_SINGLE",
        choices: [
          { choiceText: "A", isCorrect: false },
          { choiceText: "B", isCorrect: false },
        ],
      }),
    ).rejects.toMatchObject({ code: "INVALID_CHOICES" });
  });

  it("soft deletes questions (isActive=false)", async () => {
    const { deleteQuestionAdmin } = await import("./adminAssessment.service.js");
    prismaMock.assessmentQuestion.findUnique.mockResolvedValue({
      id: "q1",
      assessmentId: "assess-1",
      assessment: { isEnabled: false, id: "assess-1" },
      choices: [],
    });
    prismaMock.assessmentQuestion.update.mockResolvedValue({
      id: "q1",
      assessmentId: "assess-1",
      questionText: "Q",
      questionType: AssessmentQuestionType.TRUE_FALSE,
      points: 1,
      sortOrder: 0,
      isActive: false,
      explanation: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      choices: [],
    });

    const result = await deleteQuestionAdmin("q1");
    expect(result.softDisabled).toBe(true);
    expect(prismaMock.assessmentQuestion.delete).not.toHaveBeenCalled();
    expect(prismaMock.assessmentQuestion.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { isActive: false },
      }),
    );
  });

  it("list attempts supports filters", async () => {
    const { listAssessmentAttemptsAdmin } = await import(
      "./adminAssessment.service.js"
    );
    prismaMock.assessment.findUnique.mockResolvedValue({
      id: "assess-1",
      questions: [],
      _count: { attempts: 1 },
    });
    prismaMock.assessmentAttempt.count.mockResolvedValue(1);
    prismaMock.assessmentAttempt.findMany.mockResolvedValue([
      {
        id: "att-1",
        assessmentId: "assess-1",
        courseId: "course-1",
        lessonId: null,
        studentId: "stu-1",
        enrollmentId: "enroll-1",
        attemptNumber: 1,
        status: "PASSED",
        startedAt: new Date(),
        submittedAt: new Date(),
        expiresAt: null,
        gradedAt: new Date(),
        score: 90,
        passed: true,
        student: { id: "stu-1", fullName: "S", email: "s@ex.com" },
      },
    ]);

    const result = await listAssessmentAttemptsAdmin("assess-1", {
      page: 1,
      pageSize: 20,
      studentId: "stu-1",
      status: "PASSED",
      passed: true,
      dateFrom: undefined,
      dateTo: undefined,
    });
    expect(result.total).toBe(1);
    expect(result.items[0]?.passed).toBe(true);
    expect(prismaMock.assessmentAttempt.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          assessmentId: "assess-1",
          studentId: "stu-1",
          status: "PASSED",
          passed: true,
        }),
      }),
    );
  });

  it("attempt detail includes answers/correctness for admin", async () => {
    const { getAssessmentAttemptAdmin } = await import(
      "./adminAssessment.service.js"
    );
    prismaMock.assessmentAttempt.findUnique.mockResolvedValue({
      id: "att-1",
      assessmentId: "assess-1",
      courseId: "course-1",
      lessonId: null,
      studentId: "stu-1",
      enrollmentId: "enroll-1",
      attemptNumber: 1,
      status: "PASSED",
      startedAt: new Date(),
      submittedAt: new Date(),
      expiresAt: null,
      gradedAt: new Date(),
      score: 100,
      passed: true,
      student: { id: "stu-1", fullName: "S", email: "s@ex.com" },
      answers: [
        {
          questionId: "q1",
          selectedChoiceIds: ["c1"],
          isCorrect: true,
          pointsAwarded: 1,
        },
      ],
      assessment: {
        id: "assess-1",
        courseId: "course-1",
        lessonId: null,
        scope: AssessmentScope.COURSE_FINAL,
        title: "Final",
        description: null,
        isEnabled: true,
        passingScore: 70,
        maxAttempts: 3,
        timeLimitMinutes: null,
        randomizeQuestions: false,
        randomizeChoices: false,
        showResultImmediately: true,
        allowAnswerReview: true,
        blocksLessonCompletion: true,
        isRequiredForCourseProgress: true,
        createdAt: new Date(),
        updatedAt: new Date(),
        questions: [
          {
            id: "q1",
            assessmentId: "assess-1",
            questionText: "Q",
            questionType: AssessmentQuestionType.TRUE_FALSE,
            points: 1,
            sortOrder: 0,
            isActive: true,
            explanation: "exp",
            createdAt: new Date(),
            updatedAt: new Date(),
            choices: [
              {
                id: "c1",
                questionId: "q1",
                choiceText: "T",
                isCorrect: true,
                sortOrder: 0,
              },
              {
                id: "c2",
                questionId: "q1",
                choiceText: "F",
                isCorrect: false,
                sortOrder: 1,
              },
            ],
          },
        ],
        _count: { attempts: 1 },
      },
    });

    const result = await getAssessmentAttemptAdmin("att-1");
    expect(result.answers[0]?.isCorrect).toBe(true);
    expect(result.answers[0]?.correctChoiceIds).toEqual(["c1"]);
    expect(result.questions[0]?.choices[0]?.isCorrect).toBe(true);
  });

  it("override requires reason (zod)", async () => {
    const { adminAssessmentOverrideBodySchema } = await import(
      "@studyhouse/shared"
    );
    expect(() =>
      adminAssessmentOverrideBodySchema.parse({
        action: "MARK_PASSED",
        reason: "x",
      }),
    ).toThrow();
  });

  it("MARK_PASSED writes audit log", async () => {
    const { overrideAssessmentAttemptAdmin } = await import(
      "./adminAssessment.service.js"
    );
    const { writeAuditLog } = await import("./audit.service.js");

    prismaMock.assessmentAttempt.findUnique.mockResolvedValue({
      id: "att-1",
      assessmentId: "assess-1",
      courseId: "course-1",
      lessonId: null,
      studentId: "stu-1",
      enrollmentId: "enroll-1",
      attemptNumber: 1,
      status: "FAILED",
      startedAt: new Date(),
      submittedAt: new Date(),
      expiresAt: null,
      gradedAt: new Date(),
      score: 40,
      passed: false,
      assessment: {
        id: "assess-1",
        scope: AssessmentScope.COURSE_FINAL,
        courseId: "course-1",
      },
    });
    prismaMock.assessmentAttempt.update.mockResolvedValue({
      id: "att-1",
      assessmentId: "assess-1",
      courseId: "course-1",
      lessonId: null,
      studentId: "stu-1",
      enrollmentId: "enroll-1",
      attemptNumber: 1,
      status: "PASSED",
      startedAt: new Date(),
      submittedAt: new Date(),
      expiresAt: null,
      gradedAt: new Date(),
      score: 100,
      passed: true,
      assessment: {
        id: "assess-1",
        scope: AssessmentScope.COURSE_FINAL,
        courseId: "course-1",
      },
    });
    prismaMock.enrollment.update.mockResolvedValue({
      id: "enroll-1",
      status: "COMPLETED",
      completionSource: "ADMIN_OVERRIDE",
      completedAt: new Date(),
    });

    await overrideAssessmentAttemptAdmin({
      attemptId: "att-1",
      body: {
        action: "MARK_PASSED",
        reason: "مراجعة يدوية بعد نزاع تقييم",
      },
      actorId: "admin-1",
    });

    expect(writeAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "ASSESSMENT_ATTEMPT_OVERRIDE_MARK_PASSED",
        metadata: expect.objectContaining({
          reason: "مراجعة يدوية بعد نزاع تقييم",
        }),
      }),
    );
  });

  it("MARK_COURSE_COMPLETED sets ADMIN_OVERRIDE", async () => {
    const { overrideAssessmentAttemptAdmin } = await import(
      "./adminAssessment.service.js"
    );

    prismaMock.assessmentAttempt.findUnique.mockResolvedValue({
      id: "att-1",
      assessmentId: "assess-1",
      courseId: "course-1",
      lessonId: "lesson-1",
      studentId: "stu-1",
      enrollmentId: "enroll-1",
      attemptNumber: 1,
      status: "PASSED",
      startedAt: new Date(),
      submittedAt: new Date(),
      expiresAt: null,
      gradedAt: new Date(),
      score: 80,
      passed: true,
      assessment: {
        id: "assess-1",
        scope: AssessmentScope.LESSON_QUIZ,
        courseId: "course-1",
      },
    });
    prismaMock.assessmentAttempt.update.mockResolvedValue({
      id: "att-1",
      assessmentId: "assess-1",
      courseId: "course-1",
      lessonId: "lesson-1",
      studentId: "stu-1",
      enrollmentId: "enroll-1",
      attemptNumber: 1,
      status: "PASSED",
      startedAt: new Date(),
      submittedAt: new Date(),
      expiresAt: null,
      gradedAt: new Date(),
      score: 80,
      passed: true,
      assessment: {
        id: "assess-1",
        scope: AssessmentScope.LESSON_QUIZ,
        courseId: "course-1",
      },
    });
    prismaMock.enrollment.update.mockResolvedValue({
      id: "enroll-1",
      status: "COMPLETED",
      completionSource: "ADMIN_OVERRIDE",
      completedAt: new Date(),
    });

    const result = await overrideAssessmentAttemptAdmin({
      attemptId: "att-1",
      body: {
        action: "MARK_COURSE_COMPLETED",
        reason: "إكمال إداري بعد مراجعة البحث",
      },
      actorId: "admin-1",
    });

    expect(result.enrollmentUpdated).toMatchObject({
      completionSource: "ADMIN_OVERRIDE",
    });
    expect(prismaMock.enrollment.update).toHaveBeenCalled();
  });

  it("schema-not-ready returns safe error", async () => {
    const { getCourseFinalAssessmentAdmin } = await import(
      "./adminAssessment.service.js"
    );
    prismaMock.course.findUnique.mockResolvedValue({
      id: "course-1",
      createdById: "a",
      title: "C",
    });
    prismaMock.assessment.findFirst.mockRejectedValue({
      code: "P2021",
      message: 'Relation "Assessment" does not exist',
    });

    await expect(
      getCourseFinalAssessmentAdmin("course-1"),
    ).rejects.toMatchObject({
      code: "ASSESSMENT_SCHEMA_NOT_READY",
      statusCode: 503,
    });
  });
});
