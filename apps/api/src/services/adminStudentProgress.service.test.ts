import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  prismaMock,
  writeAuditLogMock,
  updateEnrollmentProgressPercentMock,
  evaluateCourseFinalLockMock,
} = vi.hoisted(() => ({
  prismaMock: {
    enrollment: {
      findFirst: vi.fn(),
      findUnique: vi.fn(),
      update: vi.fn(),
    },
    lesson: { findMany: vi.fn(), findFirst: vi.fn() },
    lessonProgress: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
      upsert: vi.fn(),
      update: vi.fn(),
    },
    assessment: { findFirst: vi.fn() },
    assessmentSubmission: { findUnique: vi.fn() },
    $transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) =>
      fn({
        lessonProgress: { upsert: vi.fn() },
      }),
    ),
  },
  writeAuditLogMock: vi.fn(),
  updateEnrollmentProgressPercentMock: vi.fn(async () => 100),
  evaluateCourseFinalLockMock: vi.fn(
    async (): Promise<{ locked: boolean; lockReason: string | null }> => ({
      locked: true,
      lockReason: "أكمل جميع الدروس المطلوبة أولاً (متبقي 3).",
    }),
  ),
}));

vi.mock("../lib/prisma.js", () => ({ prisma: prismaMock }));
vi.mock("./audit.service.js", () => ({ writeAuditLog: writeAuditLogMock }));
vi.mock("./studentLearning.service.js", () => ({
  updateEnrollmentProgressPercent: updateEnrollmentProgressPercentMock,
}));
// Covered against a real database in professional-qualification.integration.test.ts.
vi.mock("./qualification.service.js", () => ({ syncAutomaticQualificationSafe: vi.fn(async () => undefined) }));
vi.mock("./studentAssessment.service.js", () => ({
  evaluateCourseFinalLock: evaluateCourseFinalLockMock,
}));

import {
  completeRemainingLessonsForEnrollment,
  getEnrollmentProgressControl,
  grantFinalAssessmentAccessOverride,
  revertAdminLessonCompletion,
} from "./adminStudentProgress.service.js";

describe("adminStudentProgress.service", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("rejects non-super-admin actors", async () => {
    await expect(
      getEnrollmentProgressControl(
        { userId: "a1", role: "ADMIN" },
        "stu1",
        "en1",
      ),
    ).rejects.toMatchObject({ code: "FORBIDDEN", statusCode: 403 });
  });

  it("reports available_by_override without changing progress percent", async () => {
    prismaMock.enrollment.findFirst.mockResolvedValue({
      id: "en1",
      studentId: "stu1",
      courseId: "c1",
      status: "ACTIVE",
      progressPercent: 12,
      source: "MANUAL_ADMIN",
      finalAssessmentAccessOverrideAt: new Date("2026-11-09T00:00:00Z"),
      finalAssessmentAccessOverrideReason: "support",
      course: { id: "c1", title: "T", slug: "s", status: "PUBLISHED" },
      student: {
        id: "stu1",
        fullName: "S",
        email: "s@t.com",
        role: "STUDENT",
      },
    });
    prismaMock.lesson.findMany.mockResolvedValue([
      {
        id: "l1",
        title: "L1",
        sortOrder: 1,
        isRequired: true,
        sectionId: null,
        section: null,
      },
    ]);
    prismaMock.lessonProgress.findMany.mockResolvedValue([]);
    prismaMock.assessment.findFirst.mockResolvedValue({
      id: "a1",
      title: "Final",
      isEnabled: true,
      deliveryMode: "PDF_ASSIGNMENT",
      selfEvaluationEnabled: true,
      geminiEvaluationEnabled: true,
    });
    prismaMock.assessmentSubmission.findUnique.mockResolvedValue(null);
    evaluateCourseFinalLockMock.mockResolvedValue({
      locked: false,
      lockReason: null,
    });

    const data = await getEnrollmentProgressControl(
      { userId: "sa", role: "SUPER_ADMIN" },
      "stu1",
      "en1",
    );
    expect(data.finalEligibility.code).toBe("available_by_override");
    expect(data.progress.progressPercent).toBe(0);
    expect(data.enrollment.progressPercent).toBe(12);
  });

  it("bulk-complete is idempotent for already completed lessons", async () => {
    prismaMock.enrollment.findFirst.mockResolvedValue({
      id: "en1",
      studentId: "stu1",
      courseId: "c1",
      status: "ACTIVE",
      progressPercent: 50,
      source: "MANUAL_ADMIN",
      finalAssessmentAccessOverrideAt: null,
      finalAssessmentAccessOverrideReason: null,
      course: { id: "c1", title: "T", slug: "s", status: "PUBLISHED" },
      student: {
        id: "stu1",
        fullName: "S",
        email: "s@t.com",
        role: "STUDENT",
      },
    });
    prismaMock.lesson.findMany.mockResolvedValue([{ id: "l1" }, { id: "l2" }]);
    prismaMock.lessonProgress.findMany.mockResolvedValue([
      { lessonId: "l1", isCompleted: true },
    ]);
    const createMany = vi.fn();
    const updateMany = vi.fn();
    prismaMock.$transaction.mockImplementation(async (fn) =>
      fn({ lessonProgress: { createMany, updateMany } }),
    );

    // getEnrollmentProgressControl after action
    prismaMock.assessment.findFirst.mockResolvedValue(null);
    prismaMock.assessmentSubmission.findUnique.mockResolvedValue(null);
    evaluateCourseFinalLockMock.mockResolvedValue({
      locked: true,
      lockReason: "x",
    });
    prismaMock.lesson.findMany
      .mockResolvedValueOnce([{ id: "l1" }, { id: "l2" }])
      .mockResolvedValueOnce([
        {
          id: "l1",
          title: "L1",
          sortOrder: 1,
          isRequired: true,
          sectionId: null,
          section: null,
        },
        {
          id: "l2",
          title: "L2",
          sortOrder: 2,
          isRequired: true,
          sectionId: null,
          section: null,
        },
      ]);
    prismaMock.lessonProgress.findMany
      .mockResolvedValueOnce([{ lessonId: "l1", isCompleted: true }])
      .mockResolvedValueOnce([
        {
          lessonId: "l1",
          isCompleted: true,
          completedAt: new Date(),
          watchedSeconds: 10,
          adminCompleted: false,
          adminCompletedById: null,
        },
        {
          lessonId: "l2",
          isCompleted: true,
          completedAt: new Date(),
          watchedSeconds: 0,
          adminCompleted: true,
          adminCompletedById: "sa",
        },
      ]);

    await completeRemainingLessonsForEnrollment(
      { userId: "sa", role: "SUPER_ADMIN" },
      "stu1",
      "en1",
      "سبب إداري كافٍ",
    );
    expect(createMany).toHaveBeenCalledTimes(1);
    expect(createMany.mock.calls[0][0].data).toEqual([
      expect.objectContaining({
        lessonId: "l2",
        isCompleted: true,
        adminCompleted: true,
        watchedSeconds: 0,
      }),
    ]);
    expect(updateMany).not.toHaveBeenCalled();
    expect(writeAuditLogMock).toHaveBeenCalled();
    expect(updateEnrollmentProgressPercentMock).toHaveBeenCalled();
  });

  it("refuses revert of genuine student completion", async () => {
    prismaMock.enrollment.findFirst.mockResolvedValue({
      id: "en1",
      studentId: "stu1",
      courseId: "c1",
      status: "ACTIVE",
      progressPercent: 10,
      source: "MANUAL_ADMIN",
      course: { id: "c1", title: "T", slug: "s", status: "PUBLISHED" },
      student: {
        id: "stu1",
        fullName: "S",
        email: "s@t.com",
        role: "STUDENT",
      },
    });
    prismaMock.lessonProgress.findUnique.mockResolvedValue({
      id: "lp1",
      isCompleted: true,
      adminCompleted: false,
    });
    await expect(
      revertAdminLessonCompletion(
        { userId: "sa", role: "SUPER_ADMIN" },
        "stu1",
        "en1",
        "l1",
        "سبب كافٍ",
      ),
    ).rejects.toMatchObject({ code: "CANNOT_REVERT_STUDENT_PROGRESS" });
  });

  it("grant override does not bump progressPercent", async () => {
    prismaMock.assessment.findFirst.mockResolvedValue({
      id: "a1",
      title: "Final",
      isEnabled: true,
      deliveryMode: "PDF_ASSIGNMENT",
    });
    const afterOverride = {
      id: "en1",
      studentId: "stu1",
      courseId: "c1",
      status: "ACTIVE",
      progressPercent: 5,
      source: "MANUAL_ADMIN",
      finalAssessmentAccessOverrideAt: new Date(),
      finalAssessmentAccessOverrideReason: "سبب كافٍ جداً",
      course: { id: "c1", title: "T", slug: "s", status: "PUBLISHED" },
      student: {
        id: "stu1",
        fullName: "S",
        email: "s@t.com",
        role: "STUDENT",
      },
    };
    prismaMock.enrollment.update.mockResolvedValue(afterOverride);
    prismaMock.enrollment.findFirst
      .mockResolvedValueOnce({
        id: "en1",
        studentId: "stu1",
        courseId: "c1",
        status: "ACTIVE",
        progressPercent: 5,
        source: "MANUAL_ADMIN",
        finalAssessmentAccessOverrideAt: null,
        finalAssessmentAccessOverrideReason: null,
        course: { id: "c1", title: "T", slug: "s", status: "PUBLISHED" },
        student: {
          id: "stu1",
          fullName: "S",
          email: "s@t.com",
          role: "STUDENT",
        },
      })
      .mockResolvedValueOnce(afterOverride);
    // subsequent get
    prismaMock.lesson.findMany.mockResolvedValue([]);
    prismaMock.lessonProgress.findMany.mockResolvedValue([]);
    prismaMock.assessmentSubmission.findUnique.mockResolvedValue(null);
    evaluateCourseFinalLockMock.mockResolvedValue({
      locked: false,
      lockReason: null,
    });

    const data = await grantFinalAssessmentAccessOverride(
      { userId: "sa", role: "SUPER_ADMIN" },
      "stu1",
      "en1",
      "سبب كافٍ جداً",
    );
    expect(prismaMock.enrollment.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          finalAssessmentAccessOverrideReason: "سبب كافٍ جداً",
        }),
      }),
    );
    const updateData = prismaMock.enrollment.update.mock.calls[0][0].data;
    expect(updateData.progressPercent).toBeUndefined();
    expect(updateData.status).toBeUndefined();
    expect(updateData.completionSource).toBeUndefined();
    expect(data.finalEligibility.code).toBe("available_by_override");
  });
});
