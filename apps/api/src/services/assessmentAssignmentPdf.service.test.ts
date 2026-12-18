import { AssessmentDeliveryMode, UserRole } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { AppError } from "../lib/AppError.js";

const prismaMock = {
  assessment: {
    findUnique: vi.fn(),
    update: vi.fn(),
  },
  assessmentAssignmentFile: {
    create: vi.fn(),
    findFirst: vi.fn(),
    findMany: vi.fn(),
  },
  course: { findUnique: vi.fn() },
  enrollment: { findFirst: vi.fn() },
  appSetting: {
    findUnique: vi.fn(),
    upsert: vi.fn(),
  },
};

vi.mock("../lib/prisma.js", () => ({ prisma: prismaMock }));
vi.mock("./studentAssessment.service.js", () => ({
  withAssessmentSchemaReady: async <T>(fn: () => Promise<T>) => fn(),
}));
const storageMock = vi.hoisted(() => ({
  storeAssessmentAssignmentPdf: vi.fn(async () => ({
    provider: "cloudinary",
    key: "studyhouse/assessment-assignments/a1/x.pdf",
    url: "https://res.cloudinary.com/demo/raw/private/x.pdf",
    relativePath: null,
    originalName: "exam.pdf",
    mimeType: "application/pdf",
    size: 1200,
  })),
  deleteAssessmentAssignmentPdfObject: vi.fn(async () => undefined),
  describeAssessmentAssignmentPdf: vi.fn(() => "available"),
  openAssessmentAssignmentPdf: vi.fn(async (_meta: unknown) => ({
    stream: { pipe: vi.fn() },
    size: 1200,
  })),
}));

vi.mock("../lib/assessmentAssignmentPdfStorage.js", () => storageMock);

const cloudinaryRow = {
  id: "a1",
  courseId: "c1",
  scope: "COURSE_FINAL",
  deliveryMode: AssessmentDeliveryMode.PDF_ASSIGNMENT,
  assignmentPdfPath: null,
  assignmentPdfOriginalName: "exam.pdf",
  assignmentPdfProvider: "cloudinary",
  assignmentPdfKey: "studyhouse/assessment-assignments/a1/x.pdf",
  assignmentPdfUrl: null,
  assignmentPdfMimeType: "application/pdf",
  isEnabled: true,
};

describe("validatePdfAssignmentForEnable", () => {
  it("blocks enable when PDF is none or missing", async () => {
    const { validatePdfAssignmentForEnable } = await import(
      "./adminAssessment.service.js"
    );
    const meta = { assignmentPdfPath: null, assignmentPdfOriginalName: null };
    storageMock.describeAssessmentAssignmentPdf.mockReturnValueOnce("none");
    expect(validatePdfAssignmentForEnable(meta).ok).toBe(false);
    storageMock.describeAssessmentAssignmentPdf.mockReturnValueOnce("missing");
    const missing = validatePdfAssignmentForEnable(meta);
    expect(missing.ok).toBe(false);
    expect(missing.errors[0]).toContain("إعادة رفع");
    storageMock.describeAssessmentAssignmentPdf.mockReturnValueOnce("available");
    expect(validatePdfAssignmentForEnable(meta).ok).toBe(true);
  });
});

describe("assessment assignment PDF access", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    prismaMock.assessmentAssignmentFile.findMany.mockResolvedValue([]);
    prismaMock.assessmentAssignmentFile.create.mockResolvedValue({});
    prismaMock.assessmentAssignmentFile.findFirst.mockResolvedValue(null);
  });

  it("rejects upload when assessment is QUIZ mode", async () => {
    prismaMock.assessment.findUnique.mockResolvedValue({
      id: "a1",
      courseId: "c1",
      deliveryMode: AssessmentDeliveryMode.QUIZ,
      assignmentPdfPath: null,
      isEnabled: true,
    });
    const { uploadAssessmentAssignmentPdfAdmin } = await import(
      "./assessmentAssignmentPdf.service.js"
    );
    await expect(
      uploadAssessmentAssignmentPdfAdmin("a1", {
        fileBase64: "data:application/pdf;base64,JVBERi0x",
        fileName: "x.pdf",
      }),
    ).rejects.toBeInstanceOf(AppError);
  });

  it("upload stores full provider metadata", async () => {
    // Production upload path is additive multi-file (AssessmentAssignmentFile),
    // then mirrors newest metadata onto Assessment. It does not delete siblings.
    const assessmentBefore = {
      ...cloudinaryRow,
      assignmentPdfProvider: null,
      assignmentPdfKey: null,
      assignmentPdfUrl: null,
      assignmentPdfPath: null,
      assignmentPdfOriginalName: null,
      assignmentPdfSize: null,
    };
    const createdRow = {
      id: "file-1",
      assessmentId: "a1",
      provider: "cloudinary",
      key: "studyhouse/assessment-assignments/a1/x.pdf",
      url: "https://res.cloudinary.com/demo/raw/private/x.pdf",
      originalFileName: "exam.pdf",
      mimeType: "application/pdf",
      size: 1200,
      label: null,
      sortOrder: 0,
      isActive: true,
      uploadedById: null,
      createdAt: new Date("2026-01-01T00:00:00.000Z"),
    };
    prismaMock.assessment.findUnique.mockResolvedValue(assessmentBefore);
    prismaMock.assessmentAssignmentFile.findMany.mockResolvedValueOnce([]);
    prismaMock.assessmentAssignmentFile.create.mockResolvedValue(createdRow);
    prismaMock.assessmentAssignmentFile.findMany.mockResolvedValueOnce([
      createdRow,
    ]);
    prismaMock.assessment.update.mockImplementation(async ({ data }) => ({
      ...assessmentBefore,
      ...data,
    }));
    storageMock.describeAssessmentAssignmentPdf.mockReturnValue("available");

    const { uploadAssessmentAssignmentPdfAdmin } = await import(
      "./assessmentAssignmentPdf.service.js"
    );
    const result = await uploadAssessmentAssignmentPdfAdmin("a1", {
      fileBase64: "data:application/pdf;base64,JVBERi0x",
      fileName: "exam.pdf",
    });

    expect(storageMock.storeAssessmentAssignmentPdf).toHaveBeenCalled();
    expect(prismaMock.assessmentAssignmentFile.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          assessmentId: "a1",
          provider: "cloudinary",
          key: "studyhouse/assessment-assignments/a1/x.pdf",
          originalFileName: "exam.pdf",
          mimeType: "application/pdf",
          size: 1200,
          isActive: true,
        }),
      }),
    );
    expect(prismaMock.assessment.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          assignmentPdfProvider: "cloudinary",
          assignmentPdfKey: "studyhouse/assessment-assignments/a1/x.pdf",
          assignmentPdfUrl: "https://res.cloudinary.com/demo/raw/private/x.pdf",
          assignmentPdfMimeType: "application/pdf",
          assignmentPdfOriginalName: "exam.pdf",
          assignmentPdfSize: 1200,
          assignmentPdfPath: null,
        }),
      }),
    );
    expect(storageMock.deleteAssessmentAssignmentPdfObject).not.toHaveBeenCalled();
    expect(result.hasAssignmentPdf).toBe(true);
    expect(result.assignmentPdfStatus).toBe("available");
  });

  it("admin and student downloads use the same resolver", async () => {
    prismaMock.assessment.findUnique.mockResolvedValue(cloudinaryRow);
    prismaMock.course.findUnique.mockResolvedValue({
      id: "c1",
      status: "PUBLISHED",
    });
    prismaMock.enrollment.findFirst.mockResolvedValue({ id: "e1" });
    const {
      resolveAdminAssignmentPdfDownload,
      resolveStudentAssignmentPdfDownload,
    } = await import("./assessmentAssignmentPdf.service.js");

    const admin = await resolveAdminAssignmentPdfDownload("a1");
    const student = await resolveStudentAssignmentPdfDownload({
      studentId: "s1",
      role: UserRole.STUDENT,
      assessmentId: "a1",
    });

    expect(admin.downloadName).toBe("exam.pdf");
    expect(student.downloadName).toBe("exam.pdf");
    expect(storageMock.openAssessmentAssignmentPdf).toHaveBeenCalledTimes(2);
    expect(storageMock.openAssessmentAssignmentPdf.mock.calls[0]![0]).toEqual(
      storageMock.openAssessmentAssignmentPdf.mock.calls[1]![0],
    );
  });

  it("propagates ASSESSMENT_ASSIGNMENT_FILE_MISSING to admin and student", async () => {
    prismaMock.assessment.findUnique.mockResolvedValue(cloudinaryRow);
    prismaMock.course.findUnique.mockResolvedValue({
      id: "c1",
      status: "PUBLISHED",
    });
    prismaMock.enrollment.findFirst.mockResolvedValue({ id: "e1" });
    const missing = new AppError(
      "ASSESSMENT_ASSIGNMENT_FILE_MISSING",
      "ملف الاختبار غير متوفر حالياً",
      404,
    );
    storageMock.openAssessmentAssignmentPdf
      .mockRejectedValueOnce(missing)
      .mockRejectedValueOnce(missing);
    const {
      resolveAdminAssignmentPdfDownload,
      resolveStudentAssignmentPdfDownload,
    } = await import("./assessmentAssignmentPdf.service.js");

    await expect(resolveAdminAssignmentPdfDownload("a1")).rejects.toMatchObject({
      code: "ASSESSMENT_ASSIGNMENT_FILE_MISSING",
      statusCode: 404,
    });
    await expect(
      resolveStudentAssignmentPdfDownload({
        studentId: "s1",
        role: UserRole.STUDENT,
        assessmentId: "a1",
      }),
    ).rejects.toMatchObject({ code: "ASSESSMENT_ASSIGNMENT_FILE_MISSING" });
  });

  it("rejects student download without enrollment", async () => {
    prismaMock.assessment.findUnique.mockResolvedValue({
      id: "a1",
      courseId: "c1",
      deliveryMode: AssessmentDeliveryMode.PDF_ASSIGNMENT,
      assignmentPdfPath: "a1/file.pdf",
      assignmentPdfOriginalName: "exam.pdf",
      isEnabled: true,
    });
    prismaMock.course.findUnique.mockResolvedValue({
      id: "c1",
      status: "PUBLISHED",
    });
    prismaMock.enrollment.findFirst.mockResolvedValue(null);
    const { resolveStudentAssignmentPdfDownload } = await import(
      "./assessmentAssignmentPdf.service.js"
    );
    await expect(
      resolveStudentAssignmentPdfDownload({
        studentId: "s1",
        role: UserRole.STUDENT,
        assessmentId: "a1",
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});

describe("assessment auditor prompt", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns default prompt when unset", async () => {
    prismaMock.appSetting.findUnique.mockResolvedValue(null);
    const { getAssessmentAuditorPromptAdmin } = await import(
      "./assessmentAuditorPrompt.service.js"
    );
    const data = await getAssessmentAuditorPromptAdmin();
    expect(data.isDefault).toBe(true);
    expect(data.promptText.length).toBeGreaterThan(20);
  });

  it("student gets prompt text only", async () => {
    prismaMock.appSetting.findUnique.mockResolvedValue({
      key: "assessment_auditor_prompt",
      valueJson: { text: "برومت مخصص للاختبار".repeat(2) },
      updatedAt: new Date(),
    });
    const { getAssessmentAuditorPromptForStudent } = await import(
      "./assessmentAuditorPrompt.service.js"
    );
    const data = await getAssessmentAuditorPromptForStudent();
    expect(data.available).toBe(true);
    expect(data.promptText).toContain("برومت مخصص");
    expect(data).not.toHaveProperty("isDefault");
    expect(data).not.toHaveProperty("updatedAt");
  });

  it("admin can upsert prompt", async () => {
    prismaMock.appSetting.upsert.mockResolvedValue({
      key: "assessment_auditor_prompt",
      valueJson: { text: "نص برومت محدّث للاختبارات ".repeat(2) },
      updatedAt: new Date(),
    });
    const { updateAssessmentAuditorPromptAdmin } = await import(
      "./assessmentAuditorPrompt.service.js"
    );
    const data = await updateAssessmentAuditorPromptAdmin(
      "نص برومت محدّث للاختبارات ".repeat(2),
    );
    expect(data.isDefault).toBe(false);
    expect(prismaMock.appSetting.upsert).toHaveBeenCalled();
  });
});
