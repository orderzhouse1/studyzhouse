import path from "node:path";
import { fileURLToPath } from "node:url";

import { CourseStatus, EnrollmentStatus, UserRole } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";

const prismaMock = {
  course: { findFirst: vi.fn(), findUnique: vi.fn() },
  enrollment: { findFirst: vi.fn() },
};

vi.mock("../lib/prisma.js", () => ({ prisma: prismaMock }));

describe("courseFinalAssignment access", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("rejects non-enrolled student with 403", async () => {
    const { assertCanDownloadFinalAssignment } = await import(
      "./courseFinalAssignment.service.js"
    );

    prismaMock.course.findFirst.mockResolvedValue({
      id: "cmpi2fjew008jr00yye5pqi3x",
      slug: "mswdh-kwrs-18",
      status: CourseStatus.PUBLISHED,
    });
    prismaMock.enrollment.findFirst.mockResolvedValue(null);

    await expect(
      assertCanDownloadFinalAssignment({
        userId: "stu-1",
        role: UserRole.STUDENT,
        courseSlug: "mswdh-kwrs-18",
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN", statusCode: 403 });
  });

  it("allows enrolled student when private file exists", async () => {
    const { assertCanDownloadFinalAssignment, getPrivateCourseAssetsDir } =
      await import("./courseFinalAssignment.service.js");

    prismaMock.course.findFirst.mockResolvedValue({
      id: "cmpi2fjew008jr00yye5pqi3x",
      slug: "mswdh-kwrs-18",
      status: CourseStatus.PUBLISHED,
    });
    prismaMock.enrollment.findFirst.mockResolvedValue({
      id: "enroll-1",
      status: EnrollmentStatus.ACTIVE,
    });

    const result = await assertCanDownloadFinalAssignment({
      userId: "stu-1",
      role: UserRole.STUDENT,
      courseSlug: "mswdh-kwrs-18",
    });

    expect(result.meta.fileName).toBe(
      "content-writing-final-assignment.pdf",
    );
    expect(result.absolutePath.startsWith(getPrivateCourseAssetsDir())).toBe(
      true,
    );
    expect(result.absolutePath.includes("private")).toBe(true);
  });

  it("allows admin by course id", async () => {
    const { assertCanDownloadFinalAssignmentByCourseId } = await import(
      "./courseFinalAssignment.service.js"
    );

    prismaMock.course.findUnique.mockResolvedValue({
      id: "cmpi2fjew008jr00yye5pqi3x",
      slug: "mswdh-kwrs-18",
    });

    const result = await assertCanDownloadFinalAssignmentByCourseId({
      userId: "admin-1",
      role: UserRole.ADMIN,
      courseId: "cmpi2fjew008jr00yye5pqi3x",
    });
    expect(result.meta.courseSlug).toBe("mswdh-kwrs-18");
  });

  it("blocks path traversal outside private root", async () => {
    const { resolveFinalAssignmentAbsolutePath } = await import(
      "./courseFinalAssignment.service.js"
    );
    expect(() =>
      resolveFinalAssignmentAbsolutePath({
        courseId: "x",
        courseSlug: "mswdh-kwrs-18",
        courseTitleAr: "t",
        displayNameAr: "d",
        descriptionAr: "d",
        fileName: "x.pdf",
        relativePrivatePath: "../secret.pdf",
      }),
    ).toThrow();
  });

  it("does not keep file under web/public", () => {
    const webPublic = path.resolve(
      path.dirname(fileURLToPath(import.meta.url)),
      "../../../web/public/course-assets/mswdh-kwrs-18/content-writing-final-assignment.pdf",
    );
    const fs = require("node:fs") as typeof import("node:fs");
    expect(fs.existsSync(webPublic)).toBe(false);
  });

  it("registers protected download routes", async () => {
    const { studentRouter } = await import("../routes/student.routes.js");
    const { coursesAdminRouter } = await import(
      "../routes/coursesAdmin.routes.js"
    );

    const studentPaths = (
      studentRouter as unknown as {
        stack: Array<{ route?: { path: string } }>;
      }
    ).stack
      .filter((l) => l.route)
      .map((l) => l.route!.path);

    const adminPaths = (
      coursesAdminRouter as unknown as {
        stack: Array<{ route?: { path: string } }>;
      }
    ).stack
      .filter((l) => l.route)
      .map((l) => l.route!.path);

    expect(studentPaths).toContain(
      "/courses/:courseSlug/final-assignment/download",
    );
    expect(adminPaths).toContain("/:courseId/final-assignment/download");
  });
});
