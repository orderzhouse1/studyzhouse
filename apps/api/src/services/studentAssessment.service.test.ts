import {
  AssessmentAttemptStatus,
  AssessmentQuestionType,
  AssessmentScope,
  EnrollmentCompletionSource,
  EnrollmentStatus,
} from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";

const enrollmentFixture = {
  id: "enroll-1",
  studentId: "stu-1",
  courseId: "course-1",
  status: EnrollmentStatus.ACTIVE,
  progressPercent: 50,
  completedAt: null,
  completionSource: null,
};

const courseFixture = {
  id: "course-1",
  status: "PUBLISHED",
  title: "Course",
};

const prismaMock = {
  course: { findFirst: vi.fn() },
  enrollment: { findFirst: vi.fn(), findUnique: vi.fn(), update: vi.fn() },
  lesson: { findFirst: vi.fn(), findMany: vi.fn() },
  lessonProgress: { findMany: vi.fn() },
  assessment: { findMany: vi.fn(), findFirst: vi.fn(), findUnique: vi.fn() },
  assessmentAttempt: {
    updateMany: vi.fn(async () => ({ count: 1 })),
    findMany: vi.fn(),
    findUnique: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
  },
  assessmentAnswer: {
    findMany: vi.fn(),
    deleteMany: vi.fn(),
    createMany: vi.fn(),
  },
  // No row: an ordinary course without a qualification policy.
  courseQualificationPolicy: { findUnique: async () => null },
  $transaction: vi.fn(),
};

vi.mock("../lib/prisma.js", () => ({ prisma: prismaMock }));
// The sync hook is covered against a real database in professional-qualification.integration.test.ts.
vi.mock("./qualification.service.js", async (original) => ({
  ...(await original<typeof import("./qualification.service.js")>()),
  syncAutomaticQualificationSafe: vi.fn(async () => undefined),
}));

function baseAssessment(overrides: Record<string, unknown> = {}) {
  return {
    id: "assess-1",
    courseId: "course-1",
    lessonId: "lesson-1",
    scope: AssessmentScope.LESSON_QUIZ,
    title: "Quiz",
    description: null,
    isEnabled: true,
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
        questionText: "Q?",
        questionType: AssessmentQuestionType.TRUE_FALSE,
        points: 1,
        sortOrder: 0,
        isActive: true,
        explanation: "because",
        choices: [
          { id: "c1", choiceText: "T", isCorrect: true, sortOrder: 0 },
          { id: "c2", choiceText: "F", isCorrect: false, sortOrder: 1 },
        ],
      },
    ],
    ...overrides,
  };
}

describe("studentAssessment helpers", () => {
  it("grades MULTIPLE_CHOICE_SINGLE and TRUE_FALSE", async () => {
    const { gradeObjectiveQuestion, computeScorePercent } = await import(
      "./studentAssessment.service.js"
    );

    expect(
      gradeObjectiveQuestion({
        questionType: AssessmentQuestionType.MULTIPLE_CHOICE_SINGLE,
        points: 2,
        correctChoiceIds: ["c-right"],
        selectedChoiceIds: ["c-right"],
      }),
    ).toEqual({ isCorrect: true, pointsAwarded: 2 });

    expect(
      gradeObjectiveQuestion({
        questionType: AssessmentQuestionType.TRUE_FALSE,
        points: 1,
        correctChoiceIds: ["t"],
        selectedChoiceIds: ["f"],
      }),
    ).toEqual({ isCorrect: false, pointsAwarded: 0 });

    expect(computeScorePercent(1, 1)).toBe(100);
  });

  it("maps schema-missing prisma errors to ASSESSMENT_SCHEMA_NOT_READY", async () => {
    const { isAssessmentSchemaMissingError, throwIfSchemaNotReady } =
      await import("./studentAssessment.service.js");

    expect(
      isAssessmentSchemaMissingError({
        code: "P2021",
        message: 'Relation "Assessment" does not exist',
      }),
    ).toBe(true);

    expect(() =>
      throwIfSchemaNotReady({
        code: "P2021",
        message: 'Relation "Assessment" does not exist',
      }),
    ).toMatchObject;

    try {
      throwIfSchemaNotReady({
        code: "P2021",
        message: 'Relation "Assessment" does not exist',
      });
      expect.fail("should throw");
    } catch (err) {
      expect(err).toMatchObject({
        code: "ASSESSMENT_SCHEMA_NOT_READY",
        statusCode: 503,
      });
    }
  });
});

describe("studentAssessment Phase 3A rules", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    prismaMock.$transaction.mockImplementation(
      async (fn: (tx: typeof prismaMock) => Promise<unknown>) => fn(prismaMock),
    );
    prismaMock.course.findFirst.mockResolvedValue(courseFixture);
    prismaMock.enrollment.findFirst.mockResolvedValue(enrollmentFixture);
    prismaMock.enrollment.findUnique.mockResolvedValue({
      ...enrollmentFixture,
      finalAssessmentAccessOverrideAt: null,
    });
    prismaMock.lesson.findMany.mockResolvedValue([]);
    prismaMock.lessonProgress.findMany.mockResolvedValue([]);
    prismaMock.assessment.findMany.mockResolvedValue([]);
  });

  it("1. cannot start if not enrolled", async () => {
    const { startAssessmentAttempt } = await import(
      "./studentAssessment.service.js"
    );
    prismaMock.enrollment.findFirst.mockResolvedValue(null);
    prismaMock.assessment.findUnique.mockResolvedValue(baseAssessment());

    await expect(
      startAssessmentAttempt("stu-1", "assess-1"),
    ).rejects.toMatchObject({ code: "FORBIDDEN", statusCode: 403 });
  });

  it("2. cannot start disabled assessment", async () => {
    const { startAssessmentAttempt } = await import(
      "./studentAssessment.service.js"
    );
    prismaMock.assessment.findUnique.mockResolvedValue(
      baseAssessment({ isEnabled: false }),
    );
    prismaMock.lesson.findFirst.mockResolvedValue({ id: "lesson-1" });

    await expect(
      startAssessmentAttempt("stu-1", "assess-1"),
    ).rejects.toMatchObject({ code: "ASSESSMENT_DISABLED" });
  });

  it("3. course final locked before required lessons complete", async () => {
    const { getCourseFinalAssessmentForStudent } = await import(
      "./studentAssessment.service.js"
    );

    prismaMock.assessment.findFirst.mockResolvedValue(
      baseAssessment({
        id: "final-1",
        lessonId: null,
        scope: AssessmentScope.COURSE_FINAL,
        title: "Final",
      }),
    );
    prismaMock.assessmentAttempt.findMany.mockResolvedValue([]);
    prismaMock.lesson.findMany.mockResolvedValue([{ id: "l1" }, { id: "l2" }]);
    prismaMock.lessonProgress.findMany.mockResolvedValue([{ lessonId: "l1" }]);

    const result = await getCourseFinalAssessmentForStudent(
      "stu-1",
      "course-1",
    );
    expect(result.uiStatus).toBe("locked");
    expect(result.availability.locked).toBe(true);
    expect(result.canStart).toBe(false);
  });

  it("4. course final unlocks after required lessons + blocking quizzes passed", async () => {
    const { evaluateCourseFinalLock } = await import(
      "./studentAssessment.service.js"
    );

    prismaMock.lesson.findMany
      .mockResolvedValueOnce([{ id: "l1" }]) // required
      .mockResolvedValueOnce([{ id: "l1" }]); // published (if called)
    // requiredLessonsStats calls findMany twice in parallel - both get same mock queue
    prismaMock.lesson.findMany.mockReset();
    prismaMock.lesson.findMany.mockResolvedValue([{ id: "l1" }]);
    prismaMock.lessonProgress.findMany.mockResolvedValue([{ lessonId: "l1" }]);
    prismaMock.assessment.findMany.mockResolvedValue([
      {
        id: "quiz-1",
        lessonId: "l1",
      },
    ]);
    // for lesson lookup inside requiredLessonQuizzesPassed
    prismaMock.lesson.findMany.mockImplementation(async (args: { where?: { id?: { in?: string[] }; isRequired?: boolean } }) => {
      if (args?.where?.id?.in) {
        return [{ id: "l1", isRequired: true, status: "PUBLISHED" }];
      }
      return [{ id: "l1" }];
    });
    prismaMock.assessmentAttempt.findMany.mockResolvedValue([
      { assessmentId: "quiz-1" },
    ]);

    const lock = await evaluateCourseFinalLock("stu-1", "enroll-1", "course-1");
    expect(lock.locked).toBe(false);
  });

  it("5. reuses existing IN_PROGRESS attempt", async () => {
    const { startAssessmentAttempt } = await import(
      "./studentAssessment.service.js"
    );
    prismaMock.assessment.findUnique.mockResolvedValue(baseAssessment());
    prismaMock.lesson.findFirst.mockResolvedValue({ id: "lesson-1" });
    const existing = {
      id: "att-1",
      assessmentId: "assess-1",
      courseId: "course-1",
      lessonId: "lesson-1",
      studentId: "stu-1",
      enrollmentId: "enroll-1",
      attemptNumber: 1,
      status: AssessmentAttemptStatus.IN_PROGRESS,
      startedAt: new Date(),
      submittedAt: null,
      expiresAt: null,
      gradedAt: null,
      score: null,
      passed: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    prismaMock.assessmentAttempt.findMany.mockResolvedValue([existing]);

    const result = await startAssessmentAttempt("stu-1", "assess-1");
    expect(result.reused).toBe(true);
    expect(result.attemptId).toBe("att-1");
    expect(prismaMock.assessmentAttempt.create).not.toHaveBeenCalled();
  });

  it("6. enforces max attempts", async () => {
    const { startAssessmentAttempt } = await import(
      "./studentAssessment.service.js"
    );
    prismaMock.assessment.findUnique.mockResolvedValue(
      baseAssessment({ maxAttempts: 1 }),
    );
    prismaMock.lesson.findFirst.mockResolvedValue({ id: "lesson-1" });
    prismaMock.assessmentAttempt.findMany.mockResolvedValue([
      {
        id: "att-old",
        assessmentId: "assess-1",
        courseId: "course-1",
        lessonId: "lesson-1",
        studentId: "stu-1",
        enrollmentId: "enroll-1",
        attemptNumber: 1,
        status: AssessmentAttemptStatus.FAILED,
        startedAt: new Date(),
        submittedAt: new Date(),
        expiresAt: null,
        gradedAt: new Date(),
        score: 10,
        passed: false,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ]);

    await expect(
      startAssessmentAttempt("stu-1", "assess-1"),
    ).rejects.toMatchObject({ code: "ATTEMPTS_EXHAUSTED" });
  });

  it("7. start response does not include isCorrect", async () => {
    const { startAssessmentAttempt } = await import(
      "./studentAssessment.service.js"
    );
    prismaMock.assessment.findUnique.mockResolvedValue(baseAssessment());
    prismaMock.lesson.findFirst.mockResolvedValue({ id: "lesson-1" });
    prismaMock.assessmentAttempt.findMany.mockResolvedValue([]);
    prismaMock.assessmentAttempt.create.mockResolvedValue({
      id: "att-new",
      assessmentId: "assess-1",
      courseId: "course-1",
      lessonId: "lesson-1",
      studentId: "stu-1",
      enrollmentId: "enroll-1",
      attemptNumber: 1,
      status: AssessmentAttemptStatus.IN_PROGRESS,
      startedAt: new Date(),
      submittedAt: null,
      expiresAt: null,
      gradedAt: null,
      score: null,
      passed: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const result = await startAssessmentAttempt("stu-1", "assess-1");
    expect(JSON.stringify(result.questions)).not.toContain("isCorrect");
  });

  it("8+9. submit scores MC and TF server-side", async () => {
    const { submitAssessmentAttempt } = await import(
      "./studentAssessment.service.js"
    );

    const attempt = {
      id: "att-1",
      assessmentId: "assess-1",
      courseId: "course-1",
      lessonId: "lesson-1",
      studentId: "stu-1",
      enrollmentId: "enroll-1",
      attemptNumber: 1,
      status: AssessmentAttemptStatus.IN_PROGRESS,
      startedAt: new Date(),
      submittedAt: null,
      expiresAt: null,
      gradedAt: null,
      score: null,
      passed: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    prismaMock.assessmentAttempt.findUnique.mockResolvedValue(attempt);
    prismaMock.assessment.findUnique.mockResolvedValue(
      baseAssessment({
        questions: [
          {
            id: "q-mc",
            questionText: "MC",
            questionType: AssessmentQuestionType.MULTIPLE_CHOICE_SINGLE,
            points: 1,
            sortOrder: 0,
            isActive: true,
            explanation: null,
            choices: [
              { id: "a", choiceText: "A", isCorrect: false, sortOrder: 0 },
              { id: "b", choiceText: "B", isCorrect: true, sortOrder: 1 },
            ],
          },
          {
            id: "q-tf",
            questionText: "TF",
            questionType: AssessmentQuestionType.TRUE_FALSE,
            points: 1,
            sortOrder: 1,
            isActive: true,
            explanation: null,
            choices: [
              { id: "t", choiceText: "T", isCorrect: true, sortOrder: 0 },
              { id: "f", choiceText: "F", isCorrect: false, sortOrder: 1 },
            ],
          },
        ],
      }),
    );
    prismaMock.assessmentAttempt.update.mockResolvedValue({
      ...attempt,
      status: AssessmentAttemptStatus.PASSED,
      score: 100,
      passed: true,
      submittedAt: new Date(),
      gradedAt: new Date(),
    });

    const result = await submitAssessmentAttempt("stu-1", "att-1", [
      { questionId: "q-mc", selectedChoiceIds: ["b"] },
      { questionId: "q-tf", selectedChoiceIds: ["t"] },
    ]);

    expect(result.result).toMatchObject({
      score: 100,
      passed: true,
      status: AssessmentAttemptStatus.PASSED,
    });
    expect(prismaMock.assessmentAnswer.createMany).toHaveBeenCalled();
  });

  it("10. passing COURSE_FINAL completes enrollment with COURSE_FINAL_PASS", async () => {
    const { submitAssessmentAttempt } = await import(
      "./studentAssessment.service.js"
    );

    const attempt = {
      id: "att-final",
      assessmentId: "final-1",
      courseId: "course-1",
      lessonId: null,
      studentId: "stu-1",
      enrollmentId: "enroll-1",
      attemptNumber: 1,
      status: AssessmentAttemptStatus.IN_PROGRESS,
      startedAt: new Date(),
      submittedAt: null,
      expiresAt: null,
      gradedAt: null,
      score: null,
      passed: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    prismaMock.assessmentAttempt.findUnique.mockResolvedValue(attempt);
    prismaMock.assessment.findUnique.mockResolvedValue(
      baseAssessment({
        id: "final-1",
        lessonId: null,
        scope: AssessmentScope.COURSE_FINAL,
        title: "Final",
      }),
    );
    prismaMock.assessmentAttempt.update.mockResolvedValue({
      ...attempt,
      status: AssessmentAttemptStatus.PASSED,
      score: 100,
      passed: true,
      submittedAt: new Date(),
      gradedAt: new Date(),
    });

    const result = await submitAssessmentAttempt("stu-1", "att-final", [
      { questionId: "q1", selectedChoiceIds: ["c1"] },
    ]);

    expect(result.enrollmentCompleted).toBe(true);
    expect(prismaMock.enrollment.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "enroll-1" },
        data: expect.objectContaining({
          status: EnrollmentStatus.COMPLETED,
          completionSource: EnrollmentCompletionSource.COURSE_FINAL_PASS,
          courseFinalAttemptId: "att-final",
        }),
      }),
    );
  });

  it("11. failing COURSE_FINAL does not complete enrollment", async () => {
    const { submitAssessmentAttempt } = await import(
      "./studentAssessment.service.js"
    );

    const attempt = {
      id: "att-final",
      assessmentId: "final-1",
      courseId: "course-1",
      lessonId: null,
      studentId: "stu-1",
      enrollmentId: "enroll-1",
      attemptNumber: 1,
      status: AssessmentAttemptStatus.IN_PROGRESS,
      startedAt: new Date(),
      submittedAt: null,
      expiresAt: null,
      gradedAt: null,
      score: null,
      passed: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    prismaMock.assessmentAttempt.findUnique.mockResolvedValue(attempt);
    prismaMock.assessment.findUnique.mockResolvedValue(
      baseAssessment({
        id: "final-1",
        lessonId: null,
        scope: AssessmentScope.COURSE_FINAL,
        title: "Final",
        passingScore: 70,
      }),
    );
    prismaMock.assessmentAttempt.update.mockResolvedValue({
      ...attempt,
      status: AssessmentAttemptStatus.FAILED,
      score: 0,
      passed: false,
      submittedAt: new Date(),
      gradedAt: new Date(),
    });

    const result = await submitAssessmentAttempt("stu-1", "att-final", [
      { questionId: "q1", selectedChoiceIds: ["c2"] },
    ]);

    expect(result.enrollmentCompleted).toBe(false);
    expect(prismaMock.enrollment.update).not.toHaveBeenCalled();
  });

  it("12. expired attempt cannot be submitted", async () => {
    const { submitAssessmentAttempt } = await import(
      "./studentAssessment.service.js"
    );

    prismaMock.assessmentAttempt.findUnique.mockResolvedValue({
      id: "att-1",
      assessmentId: "assess-1",
      courseId: "course-1",
      lessonId: "lesson-1",
      studentId: "stu-1",
      enrollmentId: "enroll-1",
      attemptNumber: 1,
      status: AssessmentAttemptStatus.IN_PROGRESS,
      startedAt: new Date(Date.now() - 120_000),
      submittedAt: null,
      expiresAt: new Date(Date.now() - 60_000),
      gradedAt: null,
      score: null,
      passed: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    prismaMock.assessmentAttempt.update.mockResolvedValue({
      id: "att-1",
      assessmentId: "assess-1",
      courseId: "course-1",
      lessonId: "lesson-1",
      studentId: "stu-1",
      enrollmentId: "enroll-1",
      attemptNumber: 1,
      status: AssessmentAttemptStatus.EXPIRED,
      startedAt: new Date(Date.now() - 120_000),
      submittedAt: null,
      expiresAt: new Date(Date.now() - 60_000),
      gradedAt: new Date(),
      score: 0,
      passed: false,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    await expect(
      submitAssessmentAttempt("stu-1", "att-1", [
        { questionId: "q1", selectedChoiceIds: ["c1"] },
      ]),
    ).rejects.toMatchObject({ code: "ATTEMPT_EXPIRED" });
  });

  it("13. student cannot access another student's attempt", async () => {
    const { getAssessmentAttemptForStudent } = await import(
      "./studentAssessment.service.js"
    );

    prismaMock.assessmentAttempt.findUnique.mockResolvedValue({
      id: "att-x",
      assessmentId: "assess-1",
      courseId: "course-1",
      lessonId: null,
      studentId: "other-student",
      enrollmentId: "enroll-x",
      attemptNumber: 1,
      status: AssessmentAttemptStatus.IN_PROGRESS,
      startedAt: new Date(),
      submittedAt: null,
      expiresAt: null,
      gradedAt: null,
      score: null,
      passed: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    await expect(
      getAssessmentAttemptForStudent("stu-1", "att-x"),
    ).rejects.toMatchObject({ code: "NOT_FOUND", statusCode: 404 });
  });

  it("14. result hides answer review when allowAnswerReview=false", async () => {
    const { getAssessmentAttemptResultForStudent } = await import(
      "./studentAssessment.service.js"
    );

    prismaMock.assessmentAttempt.findUnique.mockResolvedValue({
      id: "att-1",
      assessmentId: "assess-1",
      courseId: "course-1",
      lessonId: "lesson-1",
      studentId: "stu-1",
      enrollmentId: "enroll-1",
      attemptNumber: 1,
      status: AssessmentAttemptStatus.PASSED,
      startedAt: new Date(),
      submittedAt: new Date(),
      expiresAt: null,
      gradedAt: new Date(),
      score: 100,
      passed: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    prismaMock.assessment.findUnique.mockResolvedValue(
      baseAssessment({ allowAnswerReview: false }),
    );
    prismaMock.assessmentAttempt.findMany.mockResolvedValue([
      {
        id: "att-1",
        status: AssessmentAttemptStatus.PASSED,
        attemptNumber: 1,
      },
    ]);
    prismaMock.assessmentAnswer.findMany.mockResolvedValue([
      {
        questionId: "q1",
        selectedChoiceIds: ["c1"],
        isCorrect: true,
        pointsAwarded: 1,
      },
    ]);

    const result = await getAssessmentAttemptResultForStudent("stu-1", "att-1");
    expect(result.allowAnswerReview).toBe(false);
    expect(result.review).toBeNull();
    expect(result.score).toBe(100);
    expect(result.certificateEligible).toBe(false);
  });

  it("15. schema-not-ready is handled safely", async () => {
    const { getCourseAssessmentsProgress } = await import(
      "./studentAssessment.service.js"
    );

    prismaMock.assessment.findMany.mockRejectedValue({
      code: "P2021",
      message: 'The table public.Assessment does not exist in the current database.',
    });

    await expect(
      getCourseAssessmentsProgress("stu-1", "course-1"),
    ).rejects.toMatchObject({
      code: "ASSESSMENT_SCHEMA_NOT_READY",
      statusCode: 503,
    });
  });
});

describe("student assessment routes registered", () => {
  it("registers Phase 3A paths", async () => {
    const { studentRouter } = await import("../routes/student.routes.js");
    const paths = (
      studentRouter as unknown as {
        stack: Array<{ route?: { path: string; methods: Record<string, boolean> } }>;
      }
    ).stack
      .filter((l) => l.route)
      .map((l) => {
        const methods = Object.keys(l.route!.methods)
          .filter((m) => l.route!.methods[m])
          .join(",");
        return `${methods.toUpperCase()} ${l.route!.path}`;
      });

    expect(paths).toEqual(
      expect.arrayContaining([
        "GET /courses/:courseId/assessments/progress",
        "GET /lessons/:lessonId/assessment",
        "GET /courses/:courseId/final-assessment",
        "POST /assessments/:assessmentId/start",
        "GET /assessment-attempts/:attemptId",
        "POST /assessment-attempts/:attemptId/submit",
        "GET /assessment-attempts/:attemptId/result",
      ]),
    );
  });
});
