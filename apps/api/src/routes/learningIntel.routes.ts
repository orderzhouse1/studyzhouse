import { PracticalResourceKind, PracticalSubmissionStatus, UserRole } from "@prisma/client";
import {
  practicalAssignmentUpsertSchema,
  practicalFileUploadSchema,
  practicalPreviewSchema,
  practicalReviewSchema,
  practicalSubmissionCreateSchema,
  qualificationDecisionSchema,
  qualificationPolicySchema,
  rubricReplaceSchema,
  telemetryBatchSchema,
} from "@studyhouse/shared";
import type { Request, Response } from "express";
import { Router } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";

import { AppError } from "../lib/AppError.js";
import { contentDisposition } from "../lib/practicalFileStorage.js";
import { CONTENT_WRITING_RUBRIC_TEMPLATES } from "../lib/practicalScoring.js";
import { prisma } from "../lib/prisma.js";
import { asyncHandler } from "../middlewares/asyncHandler.js";
import { writeAuditLog } from "../services/audit.service.js";
import { assertStudentEnrollmentForPublishedCourse } from "../services/studentLearning.service.js";
import { ingestTelemetryBatch, recordServerLearningEvent } from "../services/learningTelemetry.service.js";
import * as practical from "../services/practicalAssignment.service.js";
import * as activation from "../services/practicalActivation.service.js";
import * as qualification from "../services/qualification.service.js";
import * as tracking from "../services/studentTracking.service.js";
import { buildTrackingReportPdf } from "../services/trackingReportPdf.service.js";
import { validateBody } from "../validators/validate.js";

const userKey = (req: Request) => req.auth?.userId ?? req.ip ?? "anonymous";
const limiter = (windowMs: number, max: number, code: string, message: string) =>
  rateLimit({ windowMs, max, standardHeaders: true, legacyHeaders: false, keyGenerator: userKey, message: { success: false, error: { code, message } } });

/** ~1 batch / 5s per tab is normal; allow multiple tabs/devices with headroom. */
const telemetryLimiter = limiter(60_000, 60, "TELEMETRY_RATE_LIMIT", "طلبات تتبع كثيرة.");
const submissionLimiter = limiter(60 * 60_000, Number(process.env.PRACTICAL_SUBMISSION_HOURLY_LIMIT) || 12, "SUBMISSION_RATE_LIMIT", "محاولات رفع كثيرة. حاول بعد قليل.");
const previewLimiter = limiter(15 * 60_000, 10, "PREVIEW_RATE_LIMIT", "طلبات معاينة كثيرة. حاول بعد قليل.");
const exportLimiter = limiter(15 * 60_000, 20, "EXPORT_RATE_LIMIT", "طلبات تصدير كثيرة.");

const ok = (res: Response, data: unknown, status = 200) => res.status(status).json({ success: true, data });
const uid = (req: Request) => req.auth!.userId;
const isAdmin = (req: Request) => req.auth?.role === UserRole.ADMIN || req.auth?.role === UserRole.SUPER_ADMIN;
const p = (req: Request, k: string) => {
  const v = req.params[k];
  if (!v || v.length > 64) throw new AppError("VALIDATION_ERROR", "معرّف غير صالح.", 400);
  return v;
};
function sendFile(res: Response, f: { buffer: Buffer; fileName: string; mimeType: string }) {
  res.setHeader("Content-Type", f.mimeType);
  res.setHeader("Content-Disposition", contentDisposition(f.fileName));
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.send(f.buffer);
}

/* ═══════════════════════ Student (mounted under /student, STUDENT only) ═══════════════════════ */

export const studentLearningIntelRouter = Router();

studentLearningIntelRouter.post(
  "/telemetry/playback",
  telemetryLimiter,
  validateBody(telemetryBatchSchema),
  asyncHandler(async (req, res) => {
    ok(res, await ingestTelemetryBatch(uid(req), req.body, req.get("user-agent") ?? undefined), 202);
  }),
);

studentLearningIntelRouter.get(
  "/lessons/:lessonId/practical-assignments",
  asyncHandler(async (req, res) => ok(res, { items: await practical.listLessonAssignmentsForStudent(uid(req), p(req, "lessonId")) })),
);

studentLearningIntelRouter.get(
  "/courses/:courseId/qualification",
  asyncHandler(async (req, res) => {
    const studentId = uid(req);
    const courseId = p(req, "courseId");
    await assertStudentEnrollmentForPublishedCourse(studentId, courseId);
    const q = await qualification.getQualification(studentId, courseId);
    // Student-safe subset: no reviewer identity, no evaluator internals.
    ok(res, {
      status: q.status,
      enabled: !!q.policy?.enabled,
      requirements: q.policy,
      tasks: q.tasks.map((t) => ({ title: t.title, required: t.isRequired, lessonTitle: t.lessonTitle, passed: t.passed, attempts: t.attempts, bestScore: t.bestScore })),
      missingRequired: q.missingRequired,
      failedRequired: q.failedRequired,
      finalAssessment: q.finalAssessment,
      decision: q.latestDecision ? { status: q.latestDecision.status, reason: q.latestDecision.reason, at: q.latestDecision.createdAt } : null,
    });
  }),
);

studentLearningIntelRouter.get(
  "/practical-assignments/:assignmentId/files/:resourceId",
  asyncHandler(async (req, res) => sendFile(res, await practical.openTaskFileForStudent(uid(req), p(req, "assignmentId"), p(req, "resourceId")))),
);

studentLearningIntelRouter.post(
  "/practical-assignments/:assignmentId/submissions",
  submissionLimiter,
  validateBody(practicalSubmissionCreateSchema),
  asyncHandler(async (req, res) => ok(res, await practical.createSubmissionForStudent(uid(req), p(req, "assignmentId"), req.body), 201)),
);

studentLearningIntelRouter.get(
  "/practical-submissions/:submissionId",
  asyncHandler(async (req, res) => ok(res, await practical.getSubmissionStatusForStudent(uid(req), p(req, "submissionId")))),
);

studentLearningIntelRouter.get(
  "/practical-submissions/:submissionId/file",
  asyncHandler(async (req, res) => sendFile(res, await practical.openSubmissionFile(p(req, "submissionId"), { userId: uid(req), isAdmin: false }))),
);

/* ═══════════════════════ Admin (mounted under /admin/learning, ADMIN + SUPER_ADMIN) ═══════════════════════ */

export const adminLearningIntelRouter = Router();

const pageQuery = z.object({
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

// ── Student Tracking Center ──
adminLearningIntelRouter.get(
  "/students",
  asyncHandler(async (req, res) => {
    const q = pageQuery.extend({ q: z.string().max(200).optional(), courseId: z.string().max(64).optional(), enrollmentStatus: z.enum(["ACTIVE", "REVOKED", "COMPLETED"]).optional() }).parse(req.query);
    ok(res, await tracking.searchStudents(q));
  }),
);

adminLearningIntelRouter.get(
  "/students/:studentId/overview",
  asyncHandler(async (req, res) => ok(res, await tracking.getStudentOverview(p(req, "studentId")))),
);

adminLearningIntelRouter.get(
  "/students/:studentId/courses/:courseId",
  asyncHandler(async (req, res) => ok(res, await tracking.getStudentCourseDetail(p(req, "studentId"), p(req, "courseId")))),
);

const timelineQuery = z.object({
  courseId: z.string().max(64).optional(),
  lessonId: z.string().max(64).optional(),
  types: z.string().max(500).optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  before: z.coerce.date().optional(),
  limit: z.coerce.number().int().min(1).max(500).default(100),
  heartbeats: z.enum(["0", "1"]).optional(),
});

adminLearningIntelRouter.get(
  "/students/:studentId/timeline",
  asyncHandler(async (req, res) => {
    const q = timelineQuery.parse(req.query);
    ok(res, await tracking.getStudentTimeline({ studentId: p(req, "studentId"), ...q, types: q.types?.split(",").filter(Boolean), includeHeartbeats: q.heartbeats === "1" }));
  }),
);

adminLearningIntelRouter.get(
  "/students/:studentId/report.csv",
  exportLimiter,
  asyncHandler(async (req, res) => {
    const studentId = p(req, "studentId");
    const q = timelineQuery.parse(req.query);
    const student = await prisma.user.findFirst({ where: { id: studentId, role: UserRole.STUDENT }, select: { id: true } });
    if (!student) throw new AppError("NOT_FOUND", "الطالب غير موجود.", 404);
    const { items } = await tracking.getStudentTimeline({ studentId, ...q, types: q.types?.split(",").filter(Boolean), limit: 5000, includeHeartbeats: q.heartbeats === "1" });
    await writeAuditLog({ actorId: uid(req), action: "STUDENT_TRACKING_REPORT_EXPORTED", entityType: "User", entityId: studentId, metadata: { format: "csv", rows: items.length, courseId: q.courseId ?? null, from: q.from ?? null, to: q.to ?? null }, req });
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", contentDisposition(`learning-report-${studentId}.csv`));
    res.setHeader("Cache-Control", "private, no-store");
    res.send(tracking.timelineToCsv(items, { generatedAt: new Date(), studentId, epoch: tracking.telemetryEpoch() }));
  }),
);

adminLearningIntelRouter.get(
  "/students/:studentId/report.pdf",
  exportLimiter,
  asyncHandler(async (req, res) => {
    const studentId = p(req, "studentId");
    const courseId = z.string().max(64).optional().parse(typeof req.query.courseId === "string" && req.query.courseId ? req.query.courseId : undefined);
    const out = await buildTrackingReportPdf({ studentId, courseId: courseId ?? null, generatedBy: uid(req) });
    await writeAuditLog({ actorId: uid(req), action: "STUDENT_TRACKING_REPORT_EXPORTED", entityType: "User", entityId: studentId, metadata: { format: "pdf", courseId: courseId ?? null, courses: out.courses, lessons: out.lessons, bytes: out.buffer.length }, req });
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", contentDisposition(`learning-report-${studentId}.pdf`));
    res.setHeader("Cache-Control", "private, no-store");
    res.send(out.buffer);
  }),
);

adminLearningIntelRouter.post(
  "/students/:studentId/report-access",
  asyncHandler(async (req, res) => {
    const body = z.object({ kind: z.enum(["print", "view"]), courseId: z.string().max(64).nullable().optional() }).parse(req.body ?? {});
    await writeAuditLog({ actorId: uid(req), action: body.kind === "print" ? "STUDENT_TRACKING_REPORT_PRINTED" : "STUDENT_TRACKING_VIEWED", entityType: "User", entityId: p(req, "studentId"), metadata: { courseId: body.courseId ?? null }, req });
    ok(res, { logged: true });
  }),
);

// ── Practical assignments ──
adminLearningIntelRouter.get("/rubric-templates", (_req, res) => ok(res, CONTENT_WRITING_RUBRIC_TEMPLATES));

adminLearningIntelRouter.get(
  "/courses/:courseId/practical-assignments",
  asyncHandler(async (req, res) => ok(res, { items: await practical.listAssignmentsForCourseAdmin(p(req, "courseId")) })),
);

adminLearningIntelRouter.post(
  "/courses/:courseId/practical-assignments",
  validateBody(practicalAssignmentUpsertSchema),
  asyncHandler(async (req, res) => ok(res, await practical.createAssignmentAdmin(p(req, "courseId"), req.body, uid(req), req), 201)),
);

adminLearningIntelRouter.get(
  "/practical-assignments/:id",
  asyncHandler(async (req, res) => ok(res, await practical.getAssignmentAdmin(p(req, "id")))),
);

adminLearningIntelRouter.patch(
  "/practical-assignments/:id",
  validateBody(practicalAssignmentUpsertSchema.partial()),
  asyncHandler(async (req, res) => ok(res, await practical.updateAssignmentAdmin(p(req, "id"), req.body, uid(req), req))),
);

adminLearningIntelRouter.put(
  "/practical-assignments/:id/rubric",
  validateBody(rubricReplaceSchema),
  asyncHandler(async (req, res) => ok(res, await practical.replaceRubricAdmin(p(req, "id"), req.body.criteria, uid(req), req))),
);

adminLearningIntelRouter.post(
  "/practical-assignments/:id/files/:kind",
  validateBody(practicalFileUploadSchema),
  asyncHandler(async (req, res) => {
    const kind = z.nativeEnum(PracticalResourceKind).parse(req.params.kind);
    ok(res, await practical.uploadAssignmentResourceAdmin(p(req, "id"), kind, req.body, uid(req), req), 201);
  }),
);

adminLearningIntelRouter.delete(
  "/practical-assignments/:id/files/:resourceId",
  asyncHandler(async (req, res) => ok(res, await practical.removeAssignmentResourceAdmin(p(req, "id"), p(req, "resourceId"), uid(req), req))),
);

adminLearningIntelRouter.get(
  "/practical-assignments/:id/files/:resourceId",
  asyncHandler(async (req, res) => {
    const f = await practical.openResourceForAdmin(p(req, "id"), p(req, "resourceId"));
    await writeAuditLog({ actorId: uid(req), action: "PRACTICAL_FILE_DOWNLOADED", entityType: "PracticalAssignment", entityId: p(req, "id"), metadata: { resourceId: p(req, "resourceId") }, req });
    sendFile(res, f);
  }),
);

adminLearningIntelRouter.post(
  "/practical-assignments/:id/publish",
  asyncHandler(async (req, res) => ok(res, await practical.publishAssignmentAdmin(p(req, "id"), uid(req), req))),
);

adminLearningIntelRouter.post(
  "/practical-assignments/:id/status",
  asyncHandler(async (req, res) => {
    const { status } = z.object({ status: z.enum(["DRAFT", "ARCHIVED"]) }).parse(req.body);
    ok(res, await practical.setAssignmentStatusAdmin(p(req, "id"), status, uid(req), req));
  }),
);

adminLearningIntelRouter.post(
  "/practical-assignments/:id/preview",
  previewLimiter,
  validateBody(practicalPreviewSchema),
  asyncHandler(async (req, res) => ok(res, await practical.previewEvaluationAdmin(p(req, "id"), req.body.sampleText, uid(req), req))),
);

adminLearningIntelRouter.get(
  "/practical-submissions",
  asyncHandler(async (req, res) => {
    const q = pageQuery
      .extend({ assignmentId: z.string().max(64).optional(), courseId: z.string().max(64).optional(), studentId: z.string().max(64).optional(), status: z.nativeEnum(PracticalSubmissionStatus).optional() })
      .parse(req.query);
    ok(res, await practical.listSubmissionsAdmin(q));
  }),
);

adminLearningIntelRouter.get(
  "/practical-submissions/:submissionId/file",
  asyncHandler(async (req, res) => {
    const f = await practical.openSubmissionFile(p(req, "submissionId"), { userId: uid(req), isAdmin: isAdmin(req) });
    await writeAuditLog({ actorId: uid(req), action: "PRACTICAL_SUBMISSION_FILE_VIEWED", entityType: "PracticalSubmission", entityId: p(req, "submissionId"), req });
    sendFile(res, f);
  }),
);

adminLearningIntelRouter.post(
  "/practical-submissions/:submissionId/review",
  validateBody(practicalReviewSchema),
  asyncHandler(async (req, res) => ok(res, await practical.reviewSubmissionAdmin(p(req, "submissionId"), req.body.newScore, req.body.reason, uid(req), req))),
);

adminLearningIntelRouter.post(
  "/practical-submissions/:submissionId/requeue",
  asyncHandler(async (req, res) => ok(res, await practical.requeueSubmissionAdmin(p(req, "submissionId"), uid(req), req))),
);

adminLearningIntelRouter.get("/evaluation-ops", asyncHandler(async (_req, res) => ok(res, await practical.evaluationOpsSummary())));

// ── Qualification ──
adminLearningIntelRouter.get(
  "/courses/:courseId/qualification-policy",
  asyncHandler(async (req, res) => ok(res, await prisma.courseQualificationPolicy.findUnique({ where: { courseId: p(req, "courseId") } }))),
);

adminLearningIntelRouter.put(
  "/courses/:courseId/qualification-policy",
  validateBody(qualificationPolicySchema),
  asyncHandler(async (req, res) => ok(res, await qualification.upsertPolicyAdmin(p(req, "courseId"), req.body, uid(req), req))),
);

adminLearningIntelRouter.get(
  "/students/:studentId/courses/:courseId/qualification",
  asyncHandler(async (req, res) => ok(res, await qualification.getQualification(p(req, "studentId"), p(req, "courseId")))),
);

adminLearningIntelRouter.post(
  "/students/:studentId/courses/:courseId/qualification-decision",
  validateBody(qualificationDecisionSchema),
  asyncHandler(async (req, res) =>
    ok(res, await qualification.recordDecisionAdmin(p(req, "studentId"), p(req, "courseId"), req.body.status, req.body.reason, uid(req), req)),
  ),
);

// ── Readiness across courses (content-writing activation view) ──
adminLearningIntelRouter.get(
  "/readiness",
  asyncHandler(async (req, res) => {
    const ids = z.string().max(2000).optional().parse(req.query.courseIds)?.split(",").filter(Boolean);
    const courses = await prisma.course.findMany({
      where: ids?.length ? { id: { in: ids } } : { practicalAssignments: { some: {} } },
      select: { id: true, title: true, status: true, _count: { select: { lessons: true } }, qualificationPolicy: { select: { enabled: true } } },
      orderBy: { title: "asc" },
    });
    const out = [];
    for (const c of courses) {
      const items = await practical.listAssignmentsForCourseAdmin(c.id);
      out.push({
        course: { id: c.id, title: c.title, status: c.status, lessons: c._count.lessons },
        qualificationEnabled: !!c.qualificationPolicy?.enabled,
        assignments: items.length,
        ready: items.filter((i) => i.readiness.ready).length,
        published: items.filter((i) => i.status === "PUBLISHED").length,
        awaitingModelAnswer: items.filter((i) => !i.readiness.items.find((x) => x.key === "model_answer")?.ok).length,
        awaitingAcademicApproval: items.filter((i) => !i.readiness.items.find((x) => x.key === "academic_approval")?.ok).length,
      });
    }
    ok(res, { items: out });
  }),
);

// ── Academic review workspace (ADMIN + SUPER_ADMIN) ──
adminLearningIntelRouter.get(
  "/academic-review",
  asyncHandler(async (_req, res) => ok(res, await practical.listAcademicReviewAdmin())),
);
adminLearningIntelRouter.post(
  "/practical-assignments/:id/academic-approval",
  asyncHandler(async (req, res) => ok(res, await practical.approveAcademicAdmin(p(req, "id"), uid(req), req))),
);

// ── Real AI grading activation (read: admins; change: SUPER_ADMIN only) ──
const activationSchema = z.object({
  enabled: z.boolean(),
  attestations: z.object({
    dataProcessingTermsConfirmed: z.boolean(),
    ageAndRegionConfirmed: z.boolean(),
    spendingAuthorized: z.boolean(),
  }),
  monthlyBudgetUsd: z.number().positive().max(1000).nullable(),
  note: z.string().max(1000).nullable(),
});
adminLearningIntelRouter.get(
  "/ai-grading-activation",
  asyncHandler(async (_req, res) => {
    const a = await activation.getActivation();
    ok(res, { ...a, active: activation.activationGrants(a), envCeilingUsd: Number(process.env.PRACTICAL_AI_MONTHLY_BUDGET_USD) || null, model: process.env.PRACTICAL_GEMINI_MODEL ?? null });
  }),
);
adminLearningIntelRouter.put(
  "/ai-grading-activation",
  validateBody(activationSchema),
  asyncHandler(async (req, res) => {
    if (req.auth?.role !== UserRole.SUPER_ADMIN) throw new AppError("FORBIDDEN", "تفعيل التقييم الآلي متاح لمدير النظام فقط.", 403);
    ok(res, await activation.setActivationSuperAdmin(req.body, uid(req), req));
  }),
);

export { recordServerLearningEvent };
