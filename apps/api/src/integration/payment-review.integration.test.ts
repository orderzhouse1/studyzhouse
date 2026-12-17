import { randomBytes } from "node:crypto";
import fs from "node:fs/promises";

import {
  CourseStatus,
  EnrollmentStatus,
  PaymentRequestStatus,
  PricingType,
  UserRole,
  UserStatus,
} from "@prisma/client";
import { API_VERSION, apiBasePath } from "@studyhouse/shared";
import argon2 from "argon2";
import type { Express } from "express";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { resolvePaymentProofFile } from "../lib/paymentProofStorage.js";
import {
  applyIntegrationProcessEnv,
  ensureIntegrationDatabaseReady,
  hasIntegrationTestDatabase,
} from "../test/integrationEnv.js";

const PNG =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

describe.skipIf(!hasIntegrationTestDatabase())("Payment review", () => {
  let app: Express;
  let prisma: import("@prisma/client").PrismaClient;
  let base: string;
  let hash: string;
  let courseId: string;
  let adminToken: string;
  const runId = `pr${Date.now().toString(36)}${randomBytes(2).toString("hex")}`;
  const password = "PaymentReview12345!";
  let n = 0;

  const createUser = (role: UserRole) =>
    prisma.user.create({
      data: {
        email: `u${n++}-${runId}@studyhouse-integration.test`,
        fullName: "Payment Review",
        passwordHash: hash,
        role,
        status: UserStatus.ACTIVE,
      },
    });

  const login = async (email: string): Promise<string> => {
    const res = await request(app)
      .post(`${base}/auth/login`)
      .set("Origin", "http://localhost:3000")
      .send({ email, password });
    return res.body.data.accessToken;
  };

  const createPending = async () => {
    const student = await createUser(UserRole.STUDENT);
    const row = await prisma.paymentRequest.create({
      data: {
        studentId: student.id,
        courseId,
        amount: 10,
        currency: "JOD",
        transactionReference: `${runId}-${n}`,
      },
    });
    return { student, row };
  };

  const act = (id: string, action: "approve" | "reject") =>
    request(app)
      .post(`${base}/admin/payment-requests/${id}/${action}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send(action === "approve" ? {} : { rejectionReason: "اختبار" });

  beforeAll(async () => {
    applyIntegrationProcessEnv();
    const { resetEnvCache } = await import("../config/env.js");
    resetEnvCache();
    const { createApp } = await import("../app.js");
    ({ prisma } = await import("../lib/prisma.js"));
    await ensureIntegrationDatabaseReady(prisma);
    app = createApp();
    base = apiBasePath(API_VERSION);
    hash = await argon2.hash(password);
    const admin = await createUser(UserRole.ADMIN);
    const category = await prisma.category.create({
      data: { name: runId, slug: runId },
    });
    const course = await prisma.course.create({
      data: {
        title: runId,
        slug: runId,
        description: "Payment review",
        pricingType: PricingType.PAID,
        price: 10,
        currency: "JOD",
        status: CourseStatus.PUBLISHED,
        publishedAt: new Date(),
        categoryId: category.id,
        createdById: admin.id,
      },
    });
    courseId = course.id;
    adminToken = await login(admin.email);
  });

  afterAll(async () => {
    if (!prisma) return;
    await prisma.paymentRequest.deleteMany({ where: { courseId } });
    await prisma.enrollment.deleteMany({ where: { courseId } });
    await prisma.course.deleteMany({ where: { id: courseId } });
    await prisma.category.deleteMany({ where: { slug: runId } });
    await prisma.user.deleteMany({ where: { email: { contains: runId } } });
    await prisma.$disconnect();
  });

  it.each([
    ["approve", "reject"],
    ["approve", "approve"],
    ["reject", "reject"],
  ] as const)("concurrent %s/%s: exactly one wins", async (a, b) => {
    for (let i = 0; i < 5; i++) {
      const { student, row } = await createPending();
      const res = await Promise.all([act(row.id, a), act(row.id, b)]);
      expect(res.map((r) => r.status).sort()).toEqual([200, 400]);

      const after = await prisma.paymentRequest.findUniqueOrThrow({
        where: { id: row.id },
      });
      const enrolled = await prisma.enrollment.count({
        where: { studentId: student.id, status: EnrollmentStatus.ACTIVE },
      });
      expect(enrolled).toBe(
        after.status === PaymentRequestStatus.APPROVED ? 1 : 0,
      );
    }
  });

  it("serves the receipt to staff only and never exposes its path", async () => {
    const student = await createUser(UserRole.STUDENT);
    const studentToken = await login(student.email);
    const created = await request(app)
      .post(`${base}/student/payment-requests`)
      .set("Authorization", `Bearer ${studentToken}`)
      .send({
        courseId,
        paidAmount: "10",
        paymentReference: `${runId}-receipt`,
        proofImageBase64: `data:image/png;base64,${PNG}`,
      });
    expect(created.status).toBe(201);
    const row = await prisma.paymentRequest.findFirstOrThrow({
      where: { studentId: student.id },
    });
    const url = `${base}/admin/payment-requests/${row.id}`;
    try {
      const detail = await request(app)
        .get(url)
        .set("Authorization", `Bearer ${adminToken}`);
      expect(detail.body.data.hasReceipt).toBe(true);
      expect(JSON.stringify(detail.body)).not.toContain("payment-proofs");

      const ok = await request(app)
        .get(`${url}/receipt`)
        .set("Authorization", `Bearer ${adminToken}`);
      expect(ok.status).toBe(200);
      expect(ok.headers["cache-control"]).toBe("private, no-store");
      expect((ok.body as Buffer).toString("base64")).toBe(PNG);

      const denied = await request(app)
        .get(`${url}/receipt`)
        .set("Authorization", `Bearer ${studentToken}`);
      expect(denied.status).toBe(403);
      expect((await request(app).get(`${url}/receipt`)).status).toBe(401);
    } finally {
      const file = resolvePaymentProofFile(row.proofImageUrl);
      if (file) await fs.rm(file.path, { force: true });
    }
  });

  it("rejects stored names it did not generate", () => {
    expect(resolvePaymentProofFile("/x/../../.env")).toBeNull();
    expect(resolvePaymentProofFile(null)).toBeNull();
  });
});
