import { beforeEach, describe, expect, it, vi } from "vitest";

const prismaMock = vi.hoisted(() => ({
  user: { findUnique: vi.fn(), update: vi.fn() },
  courseOwnerProfile: { findUnique: vi.fn(), create: vi.fn(), update: vi.fn() },
  courseOwnerAgreement: { create: vi.fn() },
  courseOwnerAssignment: { findMany: vi.fn() },
  appSetting: { findUnique: vi.fn() },
  $transaction: vi.fn(),
}));

vi.mock("../lib/prisma.js", () => ({ prisma: prismaMock }));
vi.mock("./audit.service.js", () => ({ writeAuditLog: vi.fn() }));

import { getOwnerDashboard, promoteCourseOwner } from "./courseOwner.service.js";

describe("course owner authorization", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    prismaMock.appSetting.findUnique.mockResolvedValue(null);
    prismaMock.$transaction.mockImplementation(async (fn: (tx: typeof prismaMock) => Promise<unknown>) =>
      fn(prismaMock),
    );
  });

  it("rejects promotion from a student", async () => {
    await expect(
      promoteCourseOwner({
        actorId: "student-actor",
        actorRole: "STUDENT",
        userId: "student-1",
        reason: "ترقية تجريبية",
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN", statusCode: 403 });
    expect(prismaMock.user.update).not.toHaveBeenCalled();
  });

  it("allows an admin to promote without changing the student role", async () => {
    prismaMock.user.findUnique.mockResolvedValue({
      id: "student-1",
      role: "STUDENT",
      status: "ACTIVE",
    });
    prismaMock.courseOwnerProfile.findUnique.mockResolvedValue(null);
    prismaMock.courseOwnerProfile.create.mockResolvedValue({ id: "profile-1" });
    prismaMock.courseOwnerAgreement.create.mockResolvedValue({ id: "agreement-1" });

    const result = await promoteCourseOwner({
      actorId: "admin-1",
      actorRole: "ADMIN",
      userId: "student-1",
      reason: "ترقية من المدير",
    });

    expect(result.profileId).toBe("profile-1");
    expect(prismaMock.user.update).not.toHaveBeenCalled();
  });

  it("promotes a student without changing the student role", async () => {
    prismaMock.user.findUnique.mockResolvedValue({
      id: "student-1",
      role: "STUDENT",
      status: "ACTIVE",
    });
    prismaMock.courseOwnerProfile.findUnique.mockResolvedValue(null);
    prismaMock.courseOwnerProfile.create.mockResolvedValue({ id: "profile-1" });
    prismaMock.courseOwnerAgreement.create.mockResolvedValue({ id: "agreement-1" });

    const result = await promoteCourseOwner({
      actorId: "super-1",
      actorRole: "SUPER_ADMIN",
      userId: "student-1",
      reason: "اتفاق افتراضي",
    });

    expect(result.profileId).toBe("profile-1");
    expect(prismaMock.user.update).not.toHaveBeenCalled();
    expect(prismaMock.courseOwnerAgreement.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          companySourcedOwnerRate: expect.anything(),
          ownerSourcedOwnerRate: expect.anything(),
        }),
      }),
    );
  });

  it("blocks an owner from reading a course assigned to someone else", async () => {
    prismaMock.courseOwnerProfile.findUnique.mockResolvedValue({
      id: "profile-a",
      userId: "owner-a",
      status: "ACTIVE",
    });
    prismaMock.courseOwnerAssignment.findMany.mockResolvedValue([
      { courseId: "course-a", course: { id: "course-a", title: "أ", slug: "a", currency: "JOD" } },
    ]);

    await expect(
      getOwnerDashboard({ userId: "owner-a", courseId: "course-b" }),
    ).rejects.toMatchObject({ code: "FORBIDDEN", statusCode: 403 });
  });
});
