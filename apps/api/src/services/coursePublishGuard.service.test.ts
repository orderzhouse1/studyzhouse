import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AppError } from "../lib/AppError.js";

const prismaMock = vi.hoisted(() => ({
  user: { findUnique: vi.fn() },
  courseSection: { findMany: vi.fn() },
}));

vi.mock("../lib/prisma.js", () => ({ prisma: prismaMock }));
vi.mock("./audit.service.js", () => ({
  writeAuditLog: vi.fn(async () => undefined),
}));
vi.mock("./courseReadiness.service.js", () => ({
  computePublishReadiness: vi.fn(() => ({ canPublish: true })),
  publishReadinessMissingMessages: vi.fn(() => []),
}));

describe("coursePublishGuard synthetic fixtures", () => {
  const originalEnv = process.env.NODE_ENV;

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.NODE_ENV = "production";
  });

  afterEach(() => {
    process.env.NODE_ENV = originalEnv;
  });

  it("rejects known synthetic fixture ids/slugs/titles in production", async () => {
    const {
      assertNotSyntheticPublicCourse,
      isSyntheticPublicCourseFixture,
    } = await import("./coursePublishGuard.service.js");

    expect(
      isSyntheticPublicCourseFixture({
        id: "cmw7rgl4v0009kwy4f9krbx5g",
        title: "Anything",
        slug: "unrelated",
      }).blocked,
    ).toBe(true);

    expect(
      isSyntheticPublicCourseFixture({
        title: "Gemini Live Smoke Course",
        slug: "gemini-live-smoke",
      }).blocked,
    ).toBe(true);

    expect(
      isSyntheticPublicCourseFixture({
        title: "Gemini Quality Proxy (synthetic)",
        slug: "gemini-quality-proxy",
      }).blocked,
    ).toBe(true);

    expect(
      isSyntheticPublicCourseFixture({
        title: "Progress Control Smoke Course",
        slug: "progress-control-smoke",
      }).blocked,
    ).toBe(true);

    expect(() =>
      assertNotSyntheticPublicCourse({
        title: "x",
        slug: "progress-control-smoke",
      }),
    ).toThrow(AppError);
  });

  it("rejects synthetic fixture actor emails in production", async () => {
    const { assertNotSyntheticPublicCourse } = await import(
      "./coursePublishGuard.service.js"
    );

    expect(() =>
      assertNotSyntheticPublicCourse({
        title: "Legitimate looking title",
        slug: "legit-looking-slug",
        actorEmail: "gemini.live.super@studyzhouse.test",
      }),
    ).toThrow(/الـ smoke|الاختبار/);
  });

  it("allows legitimate educational courses in production", async () => {
    const {
      assertNotSyntheticPublicCourse,
      isSyntheticPublicCourseFixture,
    } = await import("./coursePublishGuard.service.js");

    const legit = [
      {
        title: "دورة الإبداع السينمائي مع Google Flow",
        slug: "mswdh-kwrs-24",
      },
      {
        title: "Smoke Detectors Safety for Facilities",
        slug: "smoke-detectors-safety",
      },
      {
        title: "Live Streaming Production Basics",
        slug: "live-streaming-basics",
      },
      {
        title: "Quality Assurance in Education",
        slug: "quality-assurance-education",
      },
    ];

    for (const course of legit) {
      expect(isSyntheticPublicCourseFixture(course).blocked).toBe(false);
      expect(() => assertNotSyntheticPublicCourse(course)).not.toThrow();
    }
  });

  it("does not block fixtures outside production", async () => {
    process.env.NODE_ENV = "development";
    const { assertNotSyntheticPublicCourse } = await import(
      "./coursePublishGuard.service.js"
    );

    expect(() =>
      assertNotSyntheticPublicCourse({
        title: "Gemini Live Smoke Course",
        slug: "gemini-live-smoke",
      }),
    ).not.toThrow();
  });

  it("enforcePublishReadiness blocks known fixtures before readiness checks", async () => {
    prismaMock.user.findUnique.mockResolvedValue({
      email: "owner-a@example.test",
    });
    prismaMock.courseSection.findMany.mockResolvedValue([]);

    const { enforcePublishReadinessForAdminCourse } = await import(
      "./coursePublishGuard.service.js"
    );

    await expect(
      enforcePublishReadinessForAdminCourse({
        course: {
          id: "cmw7sth7f0001kw9c0pkels6h",
          title: "Gemini Quality Proxy (synthetic)",
          slug: "gemini-quality-proxy",
        } as never,
        actorId: "admin-1",
        req: {} as never,
      }),
    ).rejects.toMatchObject({
      code: "PUBLISH_BLOCKED_SYNTHETIC",
      statusCode: 400,
    });

    expect(prismaMock.courseSection.findMany).not.toHaveBeenCalled();
  });

  it("enforcePublishReadiness allows a legitimate course actor", async () => {
    prismaMock.user.findUnique.mockResolvedValue({
      email: "owner-b@example.test",
    });
    prismaMock.courseSection.findMany.mockResolvedValue([]);

    const { enforcePublishReadinessForAdminCourse } = await import(
      "./coursePublishGuard.service.js"
    );

    await expect(
      enforcePublishReadinessForAdminCourse({
        course: {
          id: "cmw8zl32o003mjx0yhi2pkbg4",
          title: "دورة الإبداع السينمائي مع Google Flow",
          slug: "mswdh-kwrs-24",
        } as never,
        actorId: "admin-real",
        req: {} as never,
      }),
    ).resolves.toBeUndefined();
  });
});
