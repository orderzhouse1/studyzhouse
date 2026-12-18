import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const cloudinaryMock = vi.hoisted(() => ({
  utils: {
    private_download_url: vi.fn(
      () => "https://api.cloudinary.com/v1_1/demo/raw/download?signed=1",
    ),
  },
  uploader: { upload: vi.fn(), destroy: vi.fn() },
}));

vi.mock("cloudinary", () => ({ v2: cloudinaryMock }));
vi.mock("../lib/fileObjectStorage.js", () => ({
  ensureCloudinaryConfig: vi.fn(),
}));
vi.mock("../lib/uploadConfig.js", () => ({ isCloudinaryEnabled: vi.fn(() => true) }));

const fsMock = vi.hoisted(() => ({
  existsSync: vi.fn(() => false),
  createReadStream: vi.fn(),
}));
vi.mock("node:fs", () => ({ default: fsMock, ...fsMock }));

const empty = {
  assignmentPdfPath: null,
  assignmentPdfOriginalName: null,
  assignmentPdfProvider: null,
  assignmentPdfKey: null,
  assignmentPdfUrl: null,
  assignmentPdfMimeType: null,
};

const cloudinaryMeta = {
  ...empty,
  assignmentPdfOriginalName: "exam.pdf",
  assignmentPdfProvider: "cloudinary",
  assignmentPdfKey: "studyhouse/assessment-assignments/a1/x.pdf",
};

describe("describeAssessmentAssignmentPdf", () => {
  it("treats Cloudinary metadata as available", async () => {
    const { describeAssessmentAssignmentPdf } = await import(
      "../lib/assessmentAssignmentPdfStorage.js"
    );
    expect(describeAssessmentAssignmentPdf(cloudinaryMeta)).toBe("available");
  });

  it("returns none when nothing was uploaded", async () => {
    const { describeAssessmentAssignmentPdf } = await import(
      "../lib/assessmentAssignmentPdfStorage.js"
    );
    expect(describeAssessmentAssignmentPdf(empty)).toBe("none");
  });

  it("returns missing for name-only or lost local files", async () => {
    const { describeAssessmentAssignmentPdf } = await import(
      "../lib/assessmentAssignmentPdfStorage.js"
    );
    expect(
      describeAssessmentAssignmentPdf({
        ...empty,
        assignmentPdfOriginalName: "exam.pdf",
      }),
    ).toBe("missing");
    fsMock.existsSync.mockReturnValueOnce(false);
    expect(
      describeAssessmentAssignmentPdf({
        ...empty,
        assignmentPdfOriginalName: "exam.pdf",
        assignmentPdfPath: "a1/lost.pdf",
      }),
    ).toBe("missing");
    expect(
      describeAssessmentAssignmentPdf({
        ...empty,
        assignmentPdfProvider: "cloudinary",
        assignmentPdfOriginalName: "exam.pdf",
      }),
    ).toBe("missing");
  });

  it("returns available for an existing legacy local file", async () => {
    const { describeAssessmentAssignmentPdf } = await import(
      "../lib/assessmentAssignmentPdfStorage.js"
    );
    fsMock.existsSync.mockReturnValueOnce(true);
    expect(
      describeAssessmentAssignmentPdf({
        ...empty,
        assignmentPdfPath: "a1/ok.pdf",
      }),
    ).toBe("available");
  });
});

describe("openAssessmentAssignmentPdf", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockReset();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("streams Cloudinary files through a signed private download URL", async () => {
    fetchMock.mockResolvedValue(
      new Response(new Uint8Array([37, 80, 68, 70, 45]), {
        status: 200,
        headers: { "content-length": "5" },
      }),
    );
    const { openAssessmentAssignmentPdf } = await import(
      "../lib/assessmentAssignmentPdfStorage.js"
    );
    const opened = await openAssessmentAssignmentPdf(cloudinaryMeta);
    expect(opened.size).toBe(5);
    expect(cloudinaryMock.utils.private_download_url).toHaveBeenCalledWith(
      "studyhouse/assessment-assignments/a1/x.pdf",
      "",
      expect.objectContaining({ resource_type: "raw", type: "private" }),
    );
    expect(fetchMock).toHaveBeenCalledWith(
      "https://api.cloudinary.com/v1_1/demo/raw/download?signed=1",
      expect.anything(),
    );
  });

  it("returns ASSESSMENT_ASSIGNMENT_FILE_MISSING when the provider object is gone", async () => {
    fetchMock.mockResolvedValue(new Response("not found", { status: 404 }));
    const { openAssessmentAssignmentPdf } = await import(
      "../lib/assessmentAssignmentPdfStorage.js"
    );
    await expect(openAssessmentAssignmentPdf(cloudinaryMeta)).rejects.toMatchObject(
      {
        code: "ASSESSMENT_ASSIGNMENT_FILE_MISSING",
        message: "ملف الاختبار غير متوفر حالياً",
        statusCode: 404,
      },
    );
  });

  it("returns ASSESSMENT_ASSIGNMENT_FILE_MISSING for missing metadata", async () => {
    const { openAssessmentAssignmentPdf } = await import(
      "../lib/assessmentAssignmentPdfStorage.js"
    );
    await expect(
      openAssessmentAssignmentPdf({ ...empty, assignmentPdfOriginalName: "x.pdf" }),
    ).rejects.toMatchObject({ code: "ASSESSMENT_ASSIGNMENT_FILE_MISSING" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("refuses legacy URLs outside Cloudinary", async () => {
    const { openAssessmentAssignmentPdf, describeAssessmentAssignmentPdf } =
      await import("../lib/assessmentAssignmentPdfStorage.js");
    const meta = {
      ...empty,
      assignmentPdfOriginalName: "x.pdf",
      assignmentPdfUrl: "https://evil.example.com/x.pdf",
    };
    expect(describeAssessmentAssignmentPdf(meta)).toBe("missing");
    await expect(openAssessmentAssignmentPdf(meta)).rejects.toMatchObject({
      code: "ASSESSMENT_ASSIGNMENT_FILE_MISSING",
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
