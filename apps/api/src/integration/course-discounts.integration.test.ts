import { randomBytes } from "node:crypto";

import argon2 from "argon2";
import type { Express } from "express";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { API_VERSION, apiBasePath } from "@studyhouse/shared";

import {
  applyIntegrationProcessEnv,
  ensureIntegrationDatabaseReady,
  hasIntegrationTestDatabase,
} from "../test/integrationEnv.js";

const describeIntegration = hasIntegrationTestDatabase()
  ? describe
  : describe.skip;

const ORIGIN = "http://localhost:3000";

describeIntegration("Course discounts", () => {
  let app: Express;
  let prisma: import("@prisma/client").PrismaClient;
  let base: string;
  let courseId: string;
  let otherId: string;
  let studentId: string;
  let categoryId: string;

  const runId = `d${Date.now().toString(36)}${randomBytes(3).toString("hex")}`;
  const slug = `disc-${runId}`;
  const password = "DiscountIntTest12345!";
  const email = (role: string) =>
    `${role}-${runId}@studyhouse-integration.test`;
  type Agent = ReturnType<typeof request.agent>;
  const agents = {} as Record<"admin" | "super" | "student", Agent>;

  const patch = (body: object, who: keyof typeof agents = "admin") =>
    agents[who]
      .patch(`${base}/admin/courses/${courseId}`)
      .set("Origin", ORIGIN)
      .send(body);
  const publicCourse = async () =>
    (await request(app).get(`${base}/courses/${slug}`)).body.data.course;
  const pay = (paidAmount: string, extra: object = {}) =>
    agents.student
      .post(`${base}/student/payment-requests`)
      .set("Origin", ORIGIN)
      .send({ courseId, paidAmount, paymentReference: "REF-DISC-1", ...extra });

  beforeAll(async () => {
    applyIntegrationProcessEnv();
    const { resetEnvCache } = await import("../config/env.js");
    resetEnvCache();
    const { createApp } = await import("../app.js");
    ({ prisma } = await import("../lib/prisma.js"));
    await ensureIntegrationDatabaseReady(prisma);
    app = createApp();
    base = apiBasePath(API_VERSION);

    const passwordHash = await argon2.hash(password);
    const [admin, , student] = await Promise.all(
      (
        [
          ["admin", "ADMIN"],
          ["super", "SUPER_ADMIN"],
          ["student", "STUDENT"],
        ] as const
      ).map(([key, role]) =>
        prisma.user.create({
          data: {
            email: email(key),
            fullName: `Disc ${key}`,
            passwordHash,
            role,
            status: "ACTIVE",
          },
        }),
      ),
    );
    await prisma.adminProfile.create({
      data: { userId: admin!.id, jobTitle: "Int" },
    });
    studentId = student!.id;
    const category = await prisma.category.create({
      data: { name: `Cat ${runId}`, slug: `cat-${runId}` },
    });
    categoryId = category.id;
    const course = (s: string, price: number) =>
      prisma.course.create({
        data: {
          title: `Discount course ${s}`,
          slug: s,
          description: "Discount course used by integration tests.",
          status: "PUBLISHED",
          publishedAt: new Date(),
          pricingType: "PAID",
          price,
          categoryId,
          createdById: admin!.id,
        },
      });
    courseId = (await course(slug, 70)).id;
    otherId = (await course(`${slug}-b`, 40)).id;

    for (const key of ["admin", "super", "student"] as const) {
      agents[key] = request.agent(app);
      const res = await agents[key]
        .post(`${base}/auth/login`)
        .set("Origin", ORIGIN)
        .send({ email: email(key), password });
      expect(res.status).toBe(200);
    }
  });

  beforeEach(async () => {
    await prisma.enrollment.deleteMany({ where: { courseId } });
    await prisma.paymentRequest.deleteMany({ where: { courseId } });
    await prisma.course.update({
      where: { id: courseId },
      data: {
        pricingType: "PAID",
        price: 70,
        discountEnabled: false,
        discountPercent: null,
      },
    });
  });

  afterAll(async () => {
    await prisma.course.deleteMany({ where: { id: { in: [courseId, otherId] } } });
    await prisma.category.deleteMany({ where: { id: categoryId } });
    await prisma.auditLog.deleteMany({ where: { entityId: courseId } });
    await prisma.user.deleteMany({ where: { email: { contains: runId } } });
  });

  it("enables, edits and removes a discount without touching the list price", async () => {
    const on = await patch({ discountEnabled: true, discountPercent: 50 });
    expect(on.status).toBe(200);
    expect(on.body.data.course).toMatchObject({
      priceAmount: "70",
      finalPriceAmount: "35",
      discountEnabled: true,
      discountPercent: 50,
      discountAmount: "35",
    });
    expect(await publicCourse()).toMatchObject({
      priceAmount: "35",
      originalPriceAmount: "70",
      hasDiscount: true,
      discountPercent: 50,
    });

    expect((await patch({ discountPercent: 12.5 }, "super")).status).toBe(200);
    expect(await publicCourse()).toMatchObject({
      priceAmount: "61.25",
      originalPriceAmount: "70",
      discountPercent: 12.5,
    });

    // A client that predates discounts must not clear one.
    expect((await patch({ title: "Renamed discount course" })).status).toBe(200);
    expect((await publicCourse()).priceAmount).toBe("61.25");

    const off = await patch({ discountEnabled: false });
    expect(off.body.data.course).toMatchObject({
      priceAmount: "70",
      discountEnabled: false,
      discountPercent: 12.5,
    });
    expect(await publicCourse()).toMatchObject({
      priceAmount: "70",
      originalPriceAmount: "70",
      hasDiscount: false,
      discountPercent: null,
    });

    const audit = await prisma.auditLog.findFirst({
      where: { entityId: courseId, action: "COURSE_UPDATE" },
      orderBy: { createdAt: "desc" },
    });
    expect(audit?.metadataJson).toMatchObject({
      pricing: { before: { amountDue: "61.25" }, after: { amountDue: "70" } },
    });
  });

  it("rejects invalid percentages in the API and in the database", async () => {
    for (const discountPercent of [0, -10, 100, 140, 10.123, "abc"]) {
      const res = await patch({ discountEnabled: true, discountPercent });
      expect(res.status).toBe(400);
    }
    expect((await patch({ discountEnabled: true })).status).toBe(400);
    const free = await patch({ pricingType: "FREE", discountEnabled: true, discountPercent: 20 });
    expect(free.status).toBe(400);
    await expect(
      prisma.course.update({ where: { id: courseId }, data: { discountPercent: 100 } }),
    ).rejects.toThrow();
    await expect(
      prisma.course.update({ where: { id: courseId }, data: { discountEnabled: true } }),
    ).rejects.toThrow();
    expect((await publicCourse()).priceAmount).toBe("70");
  });

  it("lets only staff change a discount", async () => {
    const body = { discountEnabled: true, discountPercent: 90 };
    expect((await patch(body, "student")).status).toBe(403);
    const anonymous = await request(app)
      .patch(`${base}/admin/courses/${courseId}`)
      .set("Origin", ORIGIN)
      .send(body);
    expect(anonymous.status).toBe(401);
    expect((await publicCourse()).hasDiscount).toBe(false);
  });

  it("charges the discounted price and refuses any other amount", async () => {
    await patch({ discountEnabled: true, discountPercent: 50 });
    for (const amount of ["1", "34.99", "70"]) {
      const res = await pay(amount);
      expect(res.status).toBe(409);
      expect(res.body.error).toMatchObject({
        code: "PRICE_CHANGED",
        details: { amountDue: "35", originalPriceAmount: "70" },
      });
    }
    expect(await prisma.paymentRequest.count({ where: { courseId } })).toBe(0);

    // Pricing fields sent by the client are ignored.
    const ok = await pay("35.00", { listPrice: "1", discountPercent: 99 });
    expect(ok.status).toBe(201);
    expect(ok.body.data.paidAmount).toBe("35");
    const row = await prisma.paymentRequest.findUniqueOrThrow({
      where: { id: ok.body.data.id },
    });
    expect([row.amount, row.listPrice, row.discountPercent].map(String)).toEqual(
      ["35", "70", "50"],
    );
  });

  it("keeps submitted and approved payments unchanged when the price moves", async () => {
    await patch({ discountEnabled: true, discountPercent: 50 });
    const id = (await pay("35")).body.data.id as string;
    await patch({ discountPercent: 10, priceAmount: 90 });

    const approve = await agents.admin
      .post(`${base}/admin/payment-requests/${id}/approve`)
      .set("Origin", ORIGIN)
      .send({});
    expect(approve.status).toBe(200);
    await patch({ discountEnabled: false });

    const detail = await agents.admin.get(`${base}/admin/payment-requests/${id}`);
    expect(detail.body.data).toMatchObject({
      status: "APPROVED",
      paidAmount: "35",
      course: { coursePrice: "70", discountPercent: 50 },
    });
    const enrollment = await prisma.enrollment.findUnique({
      where: { studentId_courseId: { studentId, courseId } },
    });
    expect(enrollment?.status).toBe("ACTIVE");
  });

  it("sorts and pages the catalog by the amount due", async () => {
    const order = async (sort: string, extra = "") =>
      (
        await request(app).get(
          `${base}/courses?categorySlug=cat-${runId}&sort=${sort}${extra}`,
        )
      ).body.data.items.map((c: { id: string }) => c.id);

    expect(await order("price_asc")).toEqual([otherId, courseId]);
    await patch({ discountEnabled: true, discountPercent: 50 });
    expect(await order("price_asc")).toEqual([courseId, otherId]);
    expect(await order("price_desc")).toEqual([otherId, courseId]);
    expect(await order("price_asc", "&page=2&pageSize=1")).toEqual([otherId]);
  });

  it("shows the discounted price in saved courses and recommendations", async () => {
    await patch({ discountEnabled: true, discountPercent: 50 });
    await agents.student
      .post(`${base}/student/courses/${courseId}/save`)
      .set("Origin", ORIGIN)
      .send({});
    const expected = {
      priceAmount: "35",
      originalPriceAmount: "70",
      hasDiscount: true,
      discountPercent: 50,
    };
    const saved = await agents.student.get(`${base}/student/saved-courses`);
    expect(saved.body.data.items[0].course).toMatchObject(expected);

    const { listRecommendationsForStudent } = await import(
      "../services/studentRecommendations.service.js"
    );
    const items = await listRecommendationsForStudent(studentId, 200);
    expect(items.find((i) => i.course.id === courseId)?.course).toMatchObject(
      expected,
    );
  });
});
