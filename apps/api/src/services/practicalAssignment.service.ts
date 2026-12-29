import {
  AuditLogSeverity,
  CourseStatus,
  EvaluationJobStatus,
  LearningEventSource,
  LessonStatus,
  PracticalAssignmentStatus,
  PracticalResourceKind,
  PracticalSubmissionStatus,
  Prisma,
} from "@prisma/client";
import type { PracticalAssignmentUpsert, RubricCriterionInput } from "@studyhouse/shared";
import type { Request } from "express";
import { hostname } from "node:os";

import { AppError } from "../lib/AppError.js";
import {
  extractDocumentText,
  MIN_READABLE_CHARS,
  parseDocumentDataUrl,
  readableCharCount,
  sha256Hex,
} from "../lib/documentText.js";
import { readPrivateFile, storePrivateFile } from "../lib/practicalFileStorage.js";
import {
  InvalidAiResultError,
  professionalOutcome,
  scoreAiResult,
  UncertainAiResultError,
  validateRubric,
  type RubricSnapshotCriterion,
} from "../lib/practicalScoring.js";
import { prisma } from "../lib/prisma.js";
import { isPracticalPassEvidence, UNCOUNTED_SUBMISSION_STATUSES } from "../lib/qualificationEvidence.js";
import { writeAuditLog } from "./audit.service.js";
import { recordServerLearningEvent } from "./learningTelemetry.service.js";
import { gradingEnabled } from "./practicalActivation.service.js";
import { isProfessionalCourse, professionalAttemptRules, syncAutomaticQualificationSafe } from "./qualification.service.js";
import { attemptWindow, retryAtText } from "../lib/attemptWindow.js";
import {
  EVALUATOR_VERSION,
  ProviderPermanentError,
  ProviderTransientError,
  resolvePracticalEvaluator,
  type PracticalEvaluatorProvider,
} from "./practicalEvaluator.provider.js";
import { assertStudentEnrollmentForPublishedCourse } from "./studentLearning.service.js";
import { studentCanAccessCourse } from "../lib/qaPrivateCourses.js";

/* ═══════════════════════════ Admin: configuration ═══════════════════════════ */

const adminInclude = {
  criteria: { orderBy: { sortOrder: "asc" } },
  resources: { where: { isActive: true }, orderBy: { createdAt: "asc" } },
  lesson: { select: { id: true, title: true } },
  _count: { select: { submissions: true } },
} satisfies Prisma.PracticalAssignmentInclude;

export async function listAssignmentsForCourseAdmin(courseId: string) {
  const rows = await prisma.practicalAssignment.findMany({
    where: { courseId, status: { not: PracticalAssignmentStatus.ARCHIVED } },
    include: adminInclude,
    orderBy: [{ lessonId: "asc" }, { sortOrder: "asc" }],
  });
  return rows.map((a) => ({ ...serializeAdmin(a), readiness: readinessOf(a) }));
}

export async function getAssignmentAdmin(id: string) {
  const a = await prisma.practicalAssignment.findUnique({ where: { id }, include: adminInclude });
  if (!a) throw new AppError("NOT_FOUND", "المهمة غير موجودة.", 404);
  return { ...serializeAdmin(a), readiness: readinessOf(a) };
}

type AdminRow = Prisma.PracticalAssignmentGetPayload<{ include: typeof adminInclude }>;

function serializeAdmin(a: AdminRow) {
  return {
    id: a.id,
    courseId: a.courseId,
    lessonId: a.lessonId,
    lessonTitle: a.lesson.title,
    title: a.title,
    instructions: a.instructions,
    status: a.status,
    isRequired: a.isRequired,
    aiEnabled: a.aiEnabled,
    passThreshold: a.passThreshold,
    allowedFormats: a.allowedFormats,
    maxFileBytes: a.maxFileBytes,
    maxAttempts: a.maxAttempts,
    allowTextResponse: a.allowTextResponse,
    qualificationRelevant: a.qualificationRelevant,
    modelAnswerText: a.modelAnswerText,
    evaluatorNotes: a.evaluatorNotes,
    sortOrder: a.sortOrder,
    publishedVersionId: a.publishedVersionId,
    submissionsCount: a._count.submissions,
    criteria: a.criteria.map((c) => ({
      key: c.key,
      title: c.title,
      description: c.description,
      satisfactory: c.satisfactory,
      maxPoints: c.maxPoints,
    })),
    resources: a.resources.map((r) => ({
      id: r.id,
      kind: r.kind,
      fileName: r.originalFileName,
      mimeType: r.mimeType,
      size: r.size,
      createdAt: r.createdAt,
      hasExtractedText: !!r.extractedText,
    })),
    updatedAt: a.updatedAt,
  };
}

/** Generated academic drafts carry this marker until an administrator reviews and removes it. */
export const ACADEMIC_DRAFT_MARKER = "DRAFT — ACADEMIC REVIEW REQUIRED";

export function hasAcademicDraftMarker(a: { title: string; instructions: string; modelAnswerText: string | null; evaluatorNotes: string | null }): boolean {
  return [a.title, a.instructions, a.modelAnswerText ?? "", a.evaluatorNotes ?? ""].some((s) => s.includes(ACADEMIC_DRAFT_MARKER));
}

/** Remove the academic-draft marker (and the separator line the importer added) from a text field. */
export function stripAcademicDraftMarker(s: string | null): string | null {
  if (s == null) return s;
  const out = s
    .split("\n")
    .filter((line) => line.trim() !== ACADEMIC_DRAFT_MARKER)
    .join("\n")
    .replaceAll(ACADEMIC_DRAFT_MARKER, "")
    .replace(/^[\s—\-|:]+/, "")
    .trim();
  return out.length ? out : null;
}

/** Cross-course academic review list (ADMIN + SUPER_ADMIN). Never touches student-visible state. */
export async function listAcademicReviewAdmin() {
  const courses = await prisma.course.findMany({
    where: { practicalAssignments: { some: { status: { not: PracticalAssignmentStatus.ARCHIVED } } } },
    select: { id: true, title: true, slug: true, status: true, qualificationPolicy: { select: { enabled: true } } },
    orderBy: { title: "asc" },
  });
  const out = [];
  for (const c of courses) {
    const items = await listAssignmentsForCourseAdmin(c.id);
    const rows = items.map((a) => ({
      id: a.id,
      title: a.title,
      lessonId: a.lessonId,
      lessonTitle: a.lessonTitle,
      status: a.status,
      isRequired: a.isRequired,
      aiEnabled: a.aiEnabled,
      rubricTotal: a.criteria.reduce((t, x) => t + x.maxPoints, 0),
      criteriaCount: a.criteria.length,
      hasTaskFile: a.resources.some((r) => r.kind === PracticalResourceKind.STUDENT_TASK),
      hasModelAnswer: !!a.modelAnswerText?.trim() || a.resources.some((r) => r.kind === PracticalResourceKind.MODEL_ANSWER),
      needsAcademicApproval: !a.readiness.items.find((x) => x.key === "academic_approval")?.ok,
      ready: a.readiness.ready,
      missing: a.readiness.items.filter((x) => !x.ok).map((x) => x.label),
    }));
    out.push({
      course: { id: c.id, title: c.title, slug: c.slug, status: c.status },
      qualificationEnabled: !!c.qualificationPolicy?.enabled,
      total: rows.length,
      approved: rows.filter((r) => !r.needsAcademicApproval).length,
      ready: rows.filter((r) => r.ready).length,
      published: rows.filter((r) => r.status === PracticalAssignmentStatus.PUBLISHED).length,
      required: rows.filter((r) => r.isRequired).length,
      assignments: rows,
    });
  }
  return { courses: out };
}

/** Explicit academic approval: removes the draft marker. Does NOT publish. Audited. */
export async function approveAcademicAdmin(id: string, actorId: string, req: Request) {
  const a = await prisma.practicalAssignment.findUnique({ where: { id }, include: adminInclude });
  if (!a) throw new AppError("NOT_FOUND", "المهمة غير موجودة.", 404);
  if (!hasAcademicDraftMarker(a)) throw new AppError("ALREADY_APPROVED", "المهمة معتمدة أكاديميًا بالفعل.", 409);
  if (validateRubric(a.criteria).length) throw new AppError("RUBRIC_INVALID", "راجع معايير التقييم (المجموع يجب أن يكون 100) قبل الاعتماد.", 400);
  await prisma.practicalAssignment.update({
    where: { id },
    data: {
      title: stripAcademicDraftMarker(a.title) ?? a.title,
      instructions: stripAcademicDraftMarker(a.instructions) ?? a.instructions,
      modelAnswerText: stripAcademicDraftMarker(a.modelAnswerText),
      evaluatorNotes: stripAcademicDraftMarker(a.evaluatorNotes),
    },
  });
  await writeAuditLog({ actorId, action: "PRACTICAL_ACADEMIC_APPROVED", entityType: "PracticalAssignment", entityId: id, metadata: { courseId: a.courseId, lessonId: a.lessonId, title: a.title }, req });
  return getAssignmentAdmin(id);
}

export type ReadinessItem = { key: string; label: string; ok: boolean; detail?: string };

export function readinessOf(a: AdminRow): { ready: boolean; items: ReadinessItem[] } {
  const rubricErrors = validateRubric(a.criteria);
  const modelAnswerDocs = a.resources.filter((r) => r.kind === PracticalResourceKind.MODEL_ANSWER && r.extractedText);
  const modelAnswerChars =
    readableCharCount(a.modelAnswerText ?? "") + modelAnswerDocs.reduce((s, r) => s + readableCharCount(r.extractedText ?? ""), 0);
  const items: ReadinessItem[] = [
    { key: "instructions", label: "تعليمات واضحة للطالب", ok: readableCharCount(a.instructions) >= 30 || a.resources.some((r) => r.kind === "STUDENT_TASK"), detail: "اكتب التعليمات (30 حرفًا على الأقل) أو ارفع ملف التاسك." },
    { key: "model_answer", label: "إجابة نموذجية معتمدة", ok: !a.aiEnabled || modelAnswerChars >= 80, detail: "أضف الإجابة النموذجية نصًا أو ارفع ملفها (مطلوب للتقييم الآلي)." },
    { key: "rubric", label: "معايير تقييم مجموعها 100", ok: rubricErrors.length === 0, detail: rubricErrors.join(" ") || undefined },
    { key: "pass_rule", label: "قاعدة نجاح صالحة", ok: a.passThreshold >= 0 && a.passThreshold < 100, detail: `النجاح عند درجة أعلى من ${a.passThreshold}.` },
    { key: "formats", label: "صيغ تسليم مدعومة", ok: a.allowedFormats.length > 0 || a.allowTextResponse },
    {
      key: "academic_approval",
      label: "اعتماد أكاديمي للمسودة",
      ok: !hasAcademicDraftMarker(a),
      detail: `راجع المهمة والإجابة النموذجية ثم احذف العبارة "${ACADEMIC_DRAFT_MARKER}" من كل الحقول لاعتمادها.`,
    },
  ];
  return { ready: items.every((i) => i.ok), items };
}

export async function createAssignmentAdmin(courseId: string, input: PracticalAssignmentUpsert, actorId: string, req: Request) {
  const lesson = await prisma.lesson.findFirst({ where: { id: input.lessonId, courseId } });
  if (!lesson) throw new AppError("NOT_FOUND", "الدرس غير موجود في هذا الكورس.", 404);
  const a = await prisma.practicalAssignment.create({
    data: { ...input, courseId, createdById: actorId, status: PracticalAssignmentStatus.DRAFT },
  });
  await writeAuditLog({ actorId, action: "PRACTICAL_ASSIGNMENT_CREATED", entityType: "PracticalAssignment", entityId: a.id, metadata: { courseId, lessonId: a.lessonId, title: a.title }, req });
  return getAssignmentAdmin(a.id);
}

export async function updateAssignmentAdmin(id: string, input: Partial<PracticalAssignmentUpsert>, actorId: string, req: Request) {
  const before = await prisma.practicalAssignment.findUnique({ where: { id } });
  if (!before) throw new AppError("NOT_FOUND", "المهمة غير موجودة.", 404);
  if (input.lessonId && input.lessonId !== before.lessonId) {
    const lesson = await prisma.lesson.findFirst({ where: { id: input.lessonId, courseId: before.courseId } });
    if (!lesson) throw new AppError("NOT_FOUND", "الدرس غير موجود في هذا الكورس.", 404);
  }
  await prisma.practicalAssignment.update({ where: { id }, data: input });
  const modelAnswerChanged = input.modelAnswerText !== undefined && input.modelAnswerText !== before.modelAnswerText;
  await writeAuditLog({
    actorId,
    action: modelAnswerChanged ? "PRACTICAL_MODEL_ANSWER_CHANGED" : "PRACTICAL_ASSIGNMENT_UPDATED",
    entityType: "PracticalAssignment",
    entityId: id,
    severity: modelAnswerChanged ? AuditLogSeverity.WARNING : undefined,
    // Never copy private model-answer text into the audit log.
    metadata: { fields: Object.keys(input).filter((k) => k !== "modelAnswerText" && k !== "evaluatorNotes"), modelAnswerChanged },
    req,
  });
  // Required/qualification flags of a published task change who is qualified.
  if (before.status === PracticalAssignmentStatus.PUBLISHED && (input.isRequired !== undefined || input.qualificationRelevant !== undefined)) {
    await syncAutomaticQualificationSafe(before.courseId);
  }
  return getAssignmentAdmin(id);
}

export async function replaceRubricAdmin(id: string, criteria: RubricCriterionInput[], actorId: string, req: Request) {
  const a = await prisma.practicalAssignment.findUnique({ where: { id }, include: { criteria: true } });
  if (!a) throw new AppError("NOT_FOUND", "المهمة غير موجودة.", 404);
  const keys = new Set<string>();
  for (const c of criteria) {
    if (keys.has(c.key)) throw new AppError("VALIDATION_ERROR", `المعيار "${c.key}" مكرر.`, 400);
    keys.add(c.key);
  }
  // Drafts may total ≠ 100 while editing; publication enforces exactly 100.
  await prisma.$transaction([
    prisma.practicalRubricCriterion.deleteMany({ where: { assignmentId: id } }),
    prisma.practicalRubricCriterion.createMany({
      data: criteria.map((c, i) => ({ ...c, assignmentId: id, sortOrder: i })),
    }),
  ]);
  await writeAuditLog({
    actorId,
    action: "PRACTICAL_RUBRIC_CHANGED",
    entityType: "PracticalAssignment",
    entityId: id,
    beforeJson: { criteria: a.criteria.map((c) => ({ key: c.key, maxPoints: c.maxPoints })) },
    afterJson: { criteria: criteria.map((c) => ({ key: c.key, maxPoints: c.maxPoints })) },
    req,
  });
  return getAssignmentAdmin(id);
}

export async function uploadAssignmentResourceAdmin(
  id: string,
  kind: PracticalResourceKind,
  file: { fileName: string; dataUrl: string },
  actorId: string,
  req: Request,
) {
  const a = await prisma.practicalAssignment.findUnique({ where: { id } });
  if (!a) throw new AppError("NOT_FOUND", "المهمة غير موجودة.", 404);
  const doc = parseDocumentDataUrl(file.dataUrl, file.fileName, ["pdf", "docx", "txt"], 15 * 1024 * 1024);
  let extractedText: string | null = null;
  if (kind === PracticalResourceKind.MODEL_ANSWER) {
    const ex = await extractDocumentText(doc);
    if (readableCharCount(ex.text) < MIN_READABLE_CHARS) {
      throw new AppError(
        "UNREADABLE_FILE",
        ex.likelyScanned
          ? "يبدو أن ملف الإجابة النموذجية صورة ممسوحة ضوئيًا بلا نص قابل للقراءة. ارفع نسخة نصية (DOCX أو PDF نصي)."
          : "ملف الإجابة النموذجية فارغ أو غير مقروء.",
        400,
      );
    }
    extractedText = ex.text;
  }
  const stored = await storePrivateFile(
    kind === PracticalResourceKind.MODEL_ANSWER ? "practical-model-answer" : "practical-task",
    id,
    doc.buffer,
    doc.mimeType,
  );
  const r = await prisma.practicalAssignmentResource.create({
    data: {
      assignmentId: id,
      kind,
      provider: stored.provider,
      key: stored.key,
      originalFileName: file.fileName.slice(0, 200),
      mimeType: doc.mimeType,
      size: doc.buffer.length,
      sha256: doc.sha256,
      extractedText,
      uploadedById: actorId,
    },
  });
  await writeAuditLog({
    actorId,
    action: kind === PracticalResourceKind.MODEL_ANSWER ? "PRACTICAL_MODEL_ANSWER_FILE_UPLOADED" : "PRACTICAL_TASK_FILE_UPLOADED",
    entityType: "PracticalAssignment",
    entityId: id,
    metadata: { resourceId: r.id, fileName: r.originalFileName, size: r.size, sha256: r.sha256 },
    req,
  });
  return getAssignmentAdmin(id);
}

export async function removeAssignmentResourceAdmin(id: string, resourceId: string, actorId: string, req: Request) {
  const r = await prisma.practicalAssignmentResource.findFirst({ where: { id: resourceId, assignmentId: id } });
  if (!r) throw new AppError("NOT_FOUND", "الملف غير موجود.", 404);
  await prisma.practicalAssignmentResource.update({ where: { id: resourceId }, data: { isActive: false } });
  await writeAuditLog({ actorId, action: "PRACTICAL_RESOURCE_REMOVED", entityType: "PracticalAssignment", entityId: id, metadata: { resourceId, kind: r.kind }, req });
  return getAssignmentAdmin(id);
}

export async function openResourceForAdmin(id: string, resourceId: string) {
  const r = await prisma.practicalAssignmentResource.findFirst({ where: { id: resourceId, assignmentId: id, isActive: true } });
  if (!r) throw new AppError("NOT_FOUND", "الملف غير موجود.", 404);
  return { buffer: await readPrivateFile({ provider: r.provider as "local" | "cloudinary", key: r.key }), fileName: r.originalFileName, mimeType: r.mimeType };
}

async function buildModelAnswer(assignmentId: string, inline: string | null): Promise<string> {
  const docs = await prisma.practicalAssignmentResource.findMany({
    where: { assignmentId, kind: PracticalResourceKind.MODEL_ANSWER, isActive: true },
    orderBy: { createdAt: "asc" },
    select: { extractedText: true, originalFileName: true },
  });
  return [inline?.trim() ?? "", ...docs.map((d) => `[ملف: ${d.originalFileName}]\n${d.extractedText ?? ""}`)]
    .filter((s) => s.trim())
    .join("\n\n");
}

/** Publish: validates readiness and freezes an immutable version snapshot. */
export async function publishAssignmentAdmin(id: string, actorId: string, req: Request) {
  const a = await prisma.practicalAssignment.findUnique({ where: { id }, include: adminInclude });
  if (!a) throw new AppError("NOT_FOUND", "المهمة غير موجودة.", 404);
  const readiness = readinessOf(a);
  if (!readiness.ready) {
    throw new AppError("ASSIGNMENT_NOT_READY", "لا يمكن نشر المهمة قبل استكمال متطلبات الجاهزية.", 400, readiness.items.filter((i) => !i.ok));
  }
  const last = await prisma.practicalAssignmentVersion.findFirst({ where: { assignmentId: id }, orderBy: { version: "desc" } });
  const rubric: RubricSnapshotCriterion[] = a.criteria.map((c) => ({ key: c.key, title: c.title, description: c.description, satisfactory: c.satisfactory, maxPoints: c.maxPoints }));
  const version = await prisma.practicalAssignmentVersion.create({
    data: {
      assignmentId: id,
      version: (last?.version ?? 0) + 1,
      instructions: a.instructions,
      modelAnswerText: await buildModelAnswer(id, a.modelAnswerText),
      evaluatorNotes: a.evaluatorNotes,
      rubricJson: rubric as unknown as Prisma.InputJsonValue,
      passThreshold: a.passThreshold,
      createdById: actorId,
    },
  });
  await prisma.practicalAssignment.update({
    where: { id },
    data: { status: PracticalAssignmentStatus.PUBLISHED, publishedVersionId: version.id },
  });
  await writeAuditLog({ actorId, action: "PRACTICAL_ASSIGNMENT_PUBLISHED", entityType: "PracticalAssignment", entityId: id, metadata: { version: version.version, passThreshold: a.passThreshold }, req });
  await syncAutomaticQualificationSafe(a.courseId);
  return getAssignmentAdmin(id);
}

export async function setAssignmentStatusAdmin(id: string, status: "DRAFT" | "ARCHIVED", actorId: string, req: Request) {
  const a = await prisma.practicalAssignment.update({ where: { id }, data: { status } });
  await writeAuditLog({ actorId, action: `PRACTICAL_ASSIGNMENT_${status}`, entityType: "PracticalAssignment", entityId: id, req });
  await syncAutomaticQualificationSafe(a.courseId);
  return status === "ARCHIVED" ? { id, status } : getAssignmentAdmin(id);
}

/** Admin preview: evaluate a sample solution against the *current draft* config. Not stored as a student result. */
export async function previewEvaluationAdmin(id: string, sampleText: string, actorId: string, req: Request) {
  const a = await prisma.practicalAssignment.findUnique({ where: { id }, include: adminInclude });
  if (!a) throw new AppError("NOT_FOUND", "المهمة غير موجودة.", 404);
  const rubricErrors = validateRubric(a.criteria);
  if (rubricErrors.length) throw new AppError("RUBRIC_INVALID", rubricErrors.join(" "), 400);
  const provider = getProviderOrThrow();
  if (!provider.name.startsWith("mock") && !(await gradingEnabled())) {
    throw new AppError("AI_GRADING_DISABLED", "التقييم الآلي متوقف حاليًا. يفعّله مدير النظام من إعدادات التقييم.", 503);
  }
  {
  const rubric = a.criteria.map((c) => ({ key: c.key, title: c.title, description: c.description, satisfactory: c.satisfactory, maxPoints: c.maxPoints }));
  const modelAnswer = await buildModelAnswer(id, a.modelAnswerText);
  if (readableCharCount(modelAnswer) < 80) throw new AppError("MODEL_ANSWER_MISSING", "أضف الإجابة النموذجية قبل المعاينة.", 400);
  // Every provider attempt is audited, including failures.
  let out;
  try {
    out = await provider.evaluate({
      instructions: a.instructions,
      rubric,
      modelAnswer,
      evaluatorNotes: a.evaluatorNotes,
      submissionText: sampleText,
      passThreshold: a.passThreshold,
    });
  } catch (e) {
    await writeAuditLog({ actorId, action: "PRACTICAL_AI_PREVIEW", entityType: "PracticalAssignment", entityId: id, metadata: { provider: provider.name, isMock: false, failed: true, error: e instanceof Error ? e.name : "error" }, req });
    throw e;
  }
  await writeAuditLog({ actorId, action: "PRACTICAL_AI_PREVIEW", entityType: "PracticalAssignment", entityId: id, metadata: { provider: out.provider, model: out.model, isMock: out.isMock, inputTokens: out.inputTokens, outputTokens: out.outputTokens, costMicroUsd: out.costMicroUsd }, req });
  const scored = scoreAiResult(out.raw, rubric, a.passThreshold);
  return { isMock: out.isMock, provider: out.provider, model: out.model, ...presentScored(scored) };
  }
}

function getProviderOrThrow(): PracticalEvaluatorProvider {
  const p = resolvePracticalEvaluator();
  if (!p) throw new AppError("AI_NOT_CONFIGURED", "التقييم الآلي غير مُفعّل بعد على الخادم.", 503);
  return p;
}

/* ═══════════════════════════ Student ═══════════════════════════ */

async function loadPublishedForStudent(studentId: string, assignmentId: string) {
  const a = await prisma.practicalAssignment.findFirst({
    where: { id: assignmentId, status: PracticalAssignmentStatus.PUBLISHED },
    include: {
      lesson: { select: { status: true, title: true } },
      course: { select: { id: true, status: true } },
      resources: { where: { isActive: true, kind: PracticalResourceKind.STUDENT_TASK } },
    },
  });
  if (!a || a.lesson.status !== LessonStatus.PUBLISHED || !studentCanAccessCourse(a.course)) {
    throw new AppError("NOT_FOUND", "المهمة غير متاحة.", 404);
  }
  await assertStudentEnrollmentForPublishedCourse(studentId, a.courseId);
  return a;
}

/** Student-safe view. Never includes model answers, evaluator notes or rubric "satisfactory" guidance. */
export async function listLessonAssignmentsForStudent(studentId: string, lessonId: string) {
  const lesson = await prisma.lesson.findFirst({ where: { id: lessonId, status: LessonStatus.PUBLISHED }, select: { courseId: true } });
  if (!lesson) throw new AppError("NOT_FOUND", "الدرس غير متاح.", 404);
  await assertStudentEnrollmentForPublishedCourse(studentId, lesson.courseId);
  const rows = await prisma.practicalAssignment.findMany({
    where: { lessonId, status: PracticalAssignmentStatus.PUBLISHED },
    orderBy: { sortOrder: "asc" },
    include: {
      resources: { where: { isActive: true, kind: PracticalResourceKind.STUDENT_TASK }, select: { id: true, originalFileName: true, size: true, mimeType: true } },
      criteria: { orderBy: { sortOrder: "asc" }, select: { key: true, title: true, description: true, maxPoints: true } },
      submissions: {
        where: { studentId },
        orderBy: { attemptNo: "desc" },
        include: { version: { select: { passThreshold: true } }, evaluations: { orderBy: { createdAt: "desc" }, take: 1 }, reviews: { orderBy: { createdAt: "desc" }, take: 1 } },
      },
    },
  });
  const [aiAvailable, rules] = await Promise.all([practicalAiAvailable(), professionalAttemptRules(studentId, lesson.courseId)]);
  const professional = !!rules;
  return rows.map((a) => ({
    id: a.id,
    title: a.title,
    instructions: a.instructions,
    isRequired: a.isRequired,
    aiEnabled: a.aiEnabled,
    // false when this AI-graded assignment cannot currently be evaluated (provider not configured or grading switched off).
    evaluationAvailable: !a.aiEnabled || aiAvailable,
    passThreshold: a.passThreshold,
    allowedFormats: a.allowedFormats,
    maxFileBytes: a.maxFileBytes,
    maxAttempts: a.maxAttempts,
    allowTextResponse: a.allowTextResponse,
    criteria: a.criteria,
    files: a.resources.map((r) => ({ id: r.id, fileName: r.originalFileName, size: r.size })),
    ...countedAttempts(a.submissions, a.maxAttempts, rules),
    passed: a.submissions.some((s) => (professional ? isCurrent(s, rules) && isPracticalPassEvidence(s, { professional }) : s.status === PracticalSubmissionStatus.PASSED)),
    attempts: a.submissions.map(presentSubmissionForStudent),
  }));
}

type AttemptRules = Awaited<ReturnType<typeof professionalAttemptRules>>;
const isCurrent = (s: { createdAt: Date }, rules: AttemptRules) => !rules?.since || s.createdAt > rules.since;

/** Professional track: a used-up block of attempts reopens after the cooldown. Ordinary courses count everything. */
function countedAttempts(subs: { status: PracticalSubmissionStatus; createdAt: Date }[], max: number | null, rules: AttemptRules): { attemptsUsed: number; retryAt: Date | null } {
  const counted = subs.filter((s) => isCurrent(s, rules) && !UNCOUNTED_SUBMISSION_STATUSES.includes(s.status));
  if (!rules || max == null) return { attemptsUsed: counted.length, retryAt: null };
  const w = attemptWindow(counted.map((s) => s.createdAt).sort((a, b) => a.getTime() - b.getTime()), max, rules.cooldownHours);
  return { attemptsUsed: w.usedInBlock, retryAt: w.retryAt };
}

type SubmissionWithEval = Prisma.PracticalSubmissionGetPayload<{ include: { evaluations: true; reviews: true } }>;

function presentSubmissionForStudent(s: SubmissionWithEval) {
  const ev = s.evaluations[0];
  const review = s.reviews[0];
  const result = ev ? (ev.resultJson as unknown as ReturnType<typeof presentScored>) : null;
  return {
    id: s.id,
    attemptNo: s.attemptNo,
    status: s.status,
    fileName: s.originalFileName,
    hasText: !!s.textResponse,
    createdAt: s.createdAt,
    finalScore: s.finalScore,
    // An unusable document has no academic result to show.
    evaluation: result && s.status !== PracticalSubmissionStatus.RESUBMISSION_REQUIRED
      ? {
          totalScore: ev.totalScore,
          passed: ev.passed,
          isMock: ev.isMock,
          criteria: result.criteria,
          strengths: result.strengths,
          issues: result.issues,
          missingRequirements: result.missingRequirements,
          improvementSuggestions: result.improvementSuggestions,
          overallFeedback: result.overallFeedback,
          evaluatedAt: ev.createdAt,
        }
      : null,
    review: review ? { newScore: review.newScore, reason: review.reason, createdAt: review.createdAt } : null,
  };
}

export async function openTaskFileForStudent(studentId: string, assignmentId: string, resourceId: string) {
  const a = await loadPublishedForStudent(studentId, assignmentId);
  const r = a.resources.find((x) => x.id === resourceId);
  if (!r) throw new AppError("NOT_FOUND", "الملف غير موجود.", 404);
  await recordServerLearningEvent({ studentId, type: "ASSIGNMENT_DOWNLOADED", courseId: a.courseId, lessonId: a.lessonId, metadata: { assignmentId, resourceId } });
  return { buffer: await readPrivateFile({ provider: r.provider as "local" | "cloudinary", key: r.key }), fileName: r.originalFileName, mimeType: r.mimeType };
}

export async function openSubmissionFile(submissionId: string, viewer: { userId: string; isAdmin: boolean }) {
  const s = await prisma.practicalSubmission.findUnique({ where: { id: submissionId } });
  if (!s || (!viewer.isAdmin && s.studentId !== viewer.userId)) throw new AppError("NOT_FOUND", "الملف غير موجود.", 404);
  if (!s.provider || !s.key) throw new AppError("NOT_FOUND", "لا يوجد ملف لهذا التسليم.", 404);
  return { buffer: await readPrivateFile({ provider: s.provider as "local" | "cloudinary", key: s.key }), fileName: s.originalFileName ?? "submission", mimeType: s.mimeType ?? "application/octet-stream" };
}

export async function createSubmissionForStudent(
  studentId: string,
  assignmentId: string,
  body: { fileName?: string; dataUrl?: string; textResponse?: string },
) {
  const a = await loadPublishedForStudent(studentId, assignmentId);
  if (!a.publishedVersionId) throw new AppError("NOT_FOUND", "المهمة غير متاحة.", 404);
  if (a.aiEnabled && !(await practicalAiAvailable())) {
    // Fail closed: never accept an attempt that cannot be evaluated.
    throw new AppError("AI_EVALUATION_UNAVAILABLE", "التقييم الآلي للمهام العملية غير متاح حاليًا. سيُتاح رفع الحلول فور تفعيله.", 503);
  }
  if (!body.dataUrl && !body.textResponse?.trim()) throw new AppError("EMPTY_SUBMISSION", "ارفع ملف الحل أولًا.", 400);
  if (body.textResponse && !a.allowTextResponse && !body.dataUrl) throw new AppError("FILE_REQUIRED", "هذه المهمة تتطلب رفع ملف.", 400);

  let fileText = "";
  let parsed: ReturnType<typeof parseDocumentDataUrl> | null = null;
  if (body.dataUrl) {
    parsed = parseDocumentDataUrl(body.dataUrl, body.fileName ?? "file", a.allowedFormats, a.maxFileBytes);
    const ex = await extractDocumentText(parsed);
    if (ex.likelyScanned && readableCharCount(ex.text) < MIN_READABLE_CHARS) {
      throw new AppError("UNREADABLE_FILE", "يبدو أن الملف صور ممسوحة ضوئيًا بلا نص قابل للقراءة. ارفع الحل بصيغة DOCX أو PDF نصي.", 400);
    }
    fileText = ex.text;
  }
  const text = [fileText, a.allowTextResponse ? body.textResponse?.trim() ?? "" : ""].filter(Boolean).join("\n\n");
  if (readableCharCount(text) < MIN_READABLE_CHARS) {
    throw new AppError("EMPTY_SUBMISSION", "الحل فارغ أو قصير جدًا ولا يمكن تقييمه.", 400);
  }
  const contentHash = sha256Hex(text);

  // Identical content: do not create a new attempt or spend AI cost again.
  const latest = await prisma.practicalSubmission.findFirst({ where: { assignmentId, studentId }, orderBy: { attemptNo: "desc" }, include: { version: { select: { passThreshold: true } }, evaluations: { orderBy: { createdAt: "desc" }, take: 1 }, reviews: { orderBy: { createdAt: "desc" }, take: 1 } } });
  // Professional track: a pass without real automatic evidence, an attempt parked for a human, or anything from an
  // earlier evidence cycle must not trap the student.
  const rules = await professionalAttemptRules(studentId, a.courseId);
  const superseded =
    !!latest &&
    !!rules &&
    (!isCurrent(latest, rules) ||
      ((latest.status === PracticalSubmissionStatus.PASSED || latest.status === PracticalSubmissionStatus.MANUAL_REVIEW_REQUIRED) &&
        !isPracticalPassEvidence(latest, { professional: true })));
  if (latest && !superseded && latest.contentHash === contentHash && latest.versionId === a.publishedVersionId) {
    if (latest.status === PracticalSubmissionStatus.PROCESSING_FAILED) {
      await requeueSubmission(latest.id);
      return { submissionId: latest.id, duplicate: true, requeued: true };
    }
    return { submissionId: latest.id, duplicate: true, requeued: false };
  }
  const inFlight = await prisma.practicalSubmission.count({
    where: { assignmentId, studentId, status: { in: [PracticalSubmissionStatus.QUEUED, PracticalSubmissionStatus.EVALUATING, PracticalSubmissionStatus.UPLOADED] } },
  });
  if (inFlight > 0) throw new AppError("EVALUATION_IN_PROGRESS", "يوجد حل قيد التقييم حاليًا. انتظر النتيجة قبل إعادة الرفع.", 409);
  if (latest?.status === PracticalSubmissionStatus.PASSED && !superseded) {
    throw new AppError("ALREADY_PASSED", "لقد اجتزت هذه المهمة بالفعل.", 409);
  }
  const { attemptsUsed: used, retryAt } = countedAttempts(await prisma.practicalSubmission.findMany({ where: { assignmentId, studentId }, select: { status: true, createdAt: true } }), a.maxAttempts, rules);
  if (a.maxAttempts != null && used >= a.maxAttempts) {
    throw new AppError("ATTEMPTS_EXHAUSTED", retryAt ? `استنفدت محاولات هذه الجولة. ${retryAtText(retryAt)}` : "استنفدت عدد المحاولات المسموح بها لهذه المهمة.", 409);
  }

  const stored = parsed ? await storePrivateFile("practical-submission", studentId, parsed.buffer, parsed.mimeType) : null;
  const attemptNo = (latest?.attemptNo ?? 0) + 1;
  let submission;
  try {
    submission = await prisma.practicalSubmission.create({
      data: {
        assignmentId,
        versionId: a.publishedVersionId,
        studentId,
        courseId: a.courseId,
        attemptNo,
        status: a.aiEnabled ? PracticalSubmissionStatus.QUEUED : PracticalSubmissionStatus.MANUAL_REVIEW_REQUIRED,
        provider: stored?.provider,
        key: stored?.key,
        originalFileName: body.fileName?.slice(0, 200),
        mimeType: parsed?.mimeType,
        size: parsed?.buffer.length,
        textResponse: a.allowTextResponse ? body.textResponse?.trim() || null : null,
        extractedText: text,
        contentHash,
        ...(a.aiEnabled ? { job: { create: {} } } : {}),
      },
    });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      throw new AppError("DUPLICATE_REQUEST", "تم استلام هذا التسليم بالفعل.", 409);
    }
    throw e;
  }
  await recordServerLearningEvent({ studentId, type: "ASSIGNMENT_SUBMITTED", courseId: a.courseId, lessonId: a.lessonId, metadata: { assignmentId, attemptNo, submissionId: submission.id } });
  if (a.aiEnabled) {
    await recordServerLearningEvent({ studentId, type: "AI_EVALUATION_REQUESTED", courseId: a.courseId, lessonId: a.lessonId, metadata: { assignmentId, submissionId: submission.id } });
  }
  return { submissionId: submission.id, duplicate: false, requeued: false };
}

export async function getSubmissionStatusForStudent(studentId: string, submissionId: string) {
  const s = await prisma.practicalSubmission.findFirst({
    where: { id: submissionId, studentId },
    include: { evaluations: { orderBy: { createdAt: "desc" }, take: 1 }, reviews: { orderBy: { createdAt: "desc" }, take: 1 } },
  });
  if (!s) throw new AppError("NOT_FOUND", "التسليم غير موجود.", 404);
  return presentSubmissionForStudent(s);
}

async function requeueSubmission(submissionId: string) {
  await prisma.$transaction([
    prisma.practicalSubmission.update({ where: { id: submissionId }, data: { status: PracticalSubmissionStatus.QUEUED } }),
    prisma.evaluationJob.upsert({
      where: { submissionId },
      create: { submissionId },
      update: { status: EvaluationJobStatus.QUEUED, attempts: 0, runAfter: new Date(), lockedAt: null, lockedBy: null, lastError: null },
    }),
  ]);
}

/* ═══════════════════════════ Evaluation queue ═══════════════════════════ */

const STALE_LOCK_MS = 10 * 60 * 1000;
const WORKER_ID = `${hostname()}:${process.pid}`;

type ClaimedJob = { id: string; submissionId: string; attempts: number; maxAttempts: number };

/** Atomically claim one due job (or a stale RUNNING job). Safe across processes. */
export async function claimNextJob(workerId = WORKER_ID): Promise<ClaimedJob | null> {
  const rows = await prisma.$queryRaw<ClaimedJob[]>`
    UPDATE "EvaluationJob" SET status = 'RUNNING', "lockedAt" = now(), "lockedBy" = ${workerId},
      attempts = attempts + 1, "updatedAt" = now()
    WHERE id = (
      SELECT id FROM "EvaluationJob"
      WHERE (status = 'QUEUED' AND "runAfter" <= now())
         OR (status = 'RUNNING' AND "lockedAt" < now() - (${STALE_LOCK_MS}::int * interval '1 millisecond'))
      ORDER BY "runAfter" ASC
      FOR UPDATE SKIP LOCKED
      LIMIT 1
    )
    RETURNING id, "submissionId", attempts, "maxAttempts"`;
  return rows[0] ?? null;
}

function backoffMs(attempt: number, hint?: number) {
  return Math.max(hint ?? 0, Math.min(15 * 60_000, 30_000 * 2 ** (attempt - 1)));
}

/** Professional track: after the quick retries, keep trying hourly for about a day before asking the student to resend. */
const PROFESSIONAL_MAX_PROVIDER_ATTEMPTS = 28;
const PROFESSIONAL_SLOW_RETRY_MS = 60 * 60_000;

/** Process a claimed job. Provider failures never become academic failures. */
export async function processJob(job: ClaimedJob, provider: PracticalEvaluatorProvider | null, workerId = WORKER_ID): Promise<string> {
  const sub = await prisma.practicalSubmission.findUnique({
    where: { id: job.submissionId },
    include: { version: true, evaluations: { take: 1 } },
  });
  const finishJob = (data: Prisma.EvaluationJobUpdateManyMutationInput) =>
    prisma.evaluationJob.updateMany({ where: { id: job.id, lockedBy: workerId }, data: { ...data, lockedAt: null, lockedBy: null } });

  if (!sub) {
    await finishJob({ status: EvaluationJobStatus.FAILED, lastError: "SUBMISSION_MISSING" });
    return "missing";
  }
  // Idempotency: already evaluated (e.g. crash after commit) → just close the job.
  if (sub.evaluations.length > 0) {
    await finishJob({ status: EvaluationJobStatus.SUCCEEDED });
    return "already-evaluated";
  }
  if (!provider) {
    // Not configured: wait without consuming retry budget.
    await finishJob({ status: EvaluationJobStatus.QUEUED, attempts: { decrement: 1 }, runAfter: new Date(Date.now() + 15 * 60_000), lastError: "AI_NOT_CONFIGURED" });
    return "not-configured";
  }
  if (!provider.name.startsWith("mock") && !(await gradingEnabled())) {
    // Switched off: wait without consuming retry budget or the student's attempt.
    await finishJob({ status: EvaluationJobStatus.QUEUED, attempts: { decrement: 1 }, runAfter: new Date(Date.now() + 15 * 60_000), lastError: "AI_GRADING_DISABLED" });
    return "grading-disabled";
  }

  const professional = await isProfessionalCourse(sub.courseId);
  await prisma.practicalSubmission.update({ where: { id: sub.id }, data: { status: PracticalSubmissionStatus.EVALUATING } });
  const rubric = sub.version.rubricJson as unknown as RubricSnapshotCriterion[];
  try {
    const out = await provider.evaluate({
      instructions: sub.version.instructions,
      rubric,
      modelAnswer: sub.version.modelAnswerText,
      evaluatorNotes: sub.version.evaluatorNotes,
      submissionText: sub.extractedText ?? "",
      passThreshold: sub.version.passThreshold,
    });
    const scored = scoreAiResult(out.raw, rubric, sub.version.passThreshold);
    const outcome = professional ? professionalOutcome(scored, sub.version.passThreshold) : "decided";
    if (outcome === "uncertain") throw new UncertainAiResultError(`AI result not certain (${scored.ai.evaluation_status}, uncertainty ${scored.ai.uncertainty})`);
    const status = outcome === "resubmit"
      ? PracticalSubmissionStatus.RESUBMISSION_REQUIRED
      : scored.needsManualReview
      ? PracticalSubmissionStatus.MANUAL_REVIEW_REQUIRED
      : scored.passed
        ? PracticalSubmissionStatus.PASSED
        : PracticalSubmissionStatus.REVISION_REQUIRED;
    const committed = await prisma.$transaction(async (tx) => {
      const claim = await tx.evaluationJob.updateMany({
        where: { id: job.id, lockedBy: workerId, status: EvaluationJobStatus.RUNNING },
        data: { status: EvaluationJobStatus.SUCCEEDED, lockedAt: null, lockedBy: null, lastError: null },
      });
      if (claim.count === 0) return false; // lost the lock to a stale-recovery worker
      await tx.practicalEvaluation.create({
        data: {
          submissionId: sub.id,
          provider: out.provider,
          model: out.model,
          evaluatorVersion: EVALUATOR_VERSION,
          isMock: out.isMock,
          totalScore: scored.totalScore,
          passed: scored.passed,
          needsManualReview: scored.needsManualReview,
          resultJson: presentScored(scored) as unknown as Prisma.InputJsonValue,
          inputTokens: out.inputTokens,
          outputTokens: out.outputTokens,
          costMicroUsd: out.costMicroUsd,
          durationMs: out.durationMs,
        },
      });
      await tx.practicalSubmission.update({ where: { id: sub.id }, data: { status, finalScore: outcome === "resubmit" ? null : scored.totalScore } });
      return true;
    });
    if (committed) {
      const type = status === PracticalSubmissionStatus.PASSED ? "ASSIGNMENT_PASSED" : status === PracticalSubmissionStatus.REVISION_REQUIRED ? "ASSIGNMENT_REVISION_REQUIRED" : status === PracticalSubmissionStatus.RESUBMISSION_REQUIRED ? "ASSIGNMENT_RESUBMISSION_REQUIRED" : "ASSIGNMENT_MANUAL_REVIEW";
      await recordServerLearningEvent({ studentId: sub.studentId, type: "AI_EVALUATION_COMPLETED", courseId: sub.courseId, metadata: { submissionId: sub.id, score: scored.totalScore, isMock: out.isMock } });
      await recordServerLearningEvent({ studentId: sub.studentId, type, courseId: sub.courseId, metadata: { submissionId: sub.id, score: scored.totalScore } });
      await syncAutomaticQualificationSafe(sub.courseId, [sub.studentId]);
    }
    return committed ? status : "lost-lock";
  } catch (e) {
    const retryable = e instanceof ProviderTransientError || e instanceof InvalidAiResultError;
    const msg = (e instanceof Error ? `${e.name}: ${e.message}` : String(e)).slice(0, 500);
    if (retryable && job.attempts < job.maxAttempts) {
      await finishJob({ status: EvaluationJobStatus.QUEUED, runAfter: new Date(Date.now() + backoffMs(job.attempts, (e as ProviderTransientError).retryAfterMs)), lastError: msg });
      await prisma.practicalSubmission.update({ where: { id: sub.id }, data: { status: PracticalSubmissionStatus.QUEUED } });
      return "retry";
    }
    const refused = e instanceof ProviderPermanentError && e.code === "MODEL_REFUSAL";
    const providerProblem = e instanceof ProviderTransientError || (e instanceof ProviderPermanentError && !refused);
    if (professional && providerProblem && job.attempts < PROFESSIONAL_MAX_PROVIDER_ATTEMPTS) {
      await finishJob({ status: EvaluationJobStatus.QUEUED, runAfter: new Date(Date.now() + PROFESSIONAL_SLOW_RETRY_MS), lastError: msg });
      await prisma.practicalSubmission.update({ where: { id: sub.id }, data: { status: PracticalSubmissionStatus.QUEUED } });
      return "retry";
    }
    // Exhausted or permanent: route to humans. Never an academic failure.
    // Professional track has no human step: a refused document needs a new file, anything else is recoverable
    // (identical resubmission or an admin requeue evaluates it again). Neither consumes the attempt.
    // Provider/API errors (auth, quota, outages) never consume the student's attempt: PROCESSING_FAILED is
    // not counted and an identical resubmission requeues it. Content-related outcomes (unusable AI result,
    // model refusal) go to a human reviewer.
    const toHuman = !professional && (e instanceof InvalidAiResultError || refused);
    const finalStatus = toHuman
      ? PracticalSubmissionStatus.MANUAL_REVIEW_REQUIRED
      : professional && refused
        ? PracticalSubmissionStatus.RESUBMISSION_REQUIRED
        : PracticalSubmissionStatus.PROCESSING_FAILED;
    await finishJob({ status: EvaluationJobStatus.FAILED, lastError: msg });
    await prisma.practicalSubmission.update({ where: { id: sub.id }, data: { status: finalStatus } });
    await syncAutomaticQualificationSafe(sub.courseId, [sub.studentId]);
    return finalStatus;
  }
}

/** Run up to `max` jobs. Returns number processed. */
export async function runEvaluationBatch(max = 3): Promise<number> {
  let provider: PracticalEvaluatorProvider | null = null;
  try {
    provider = resolvePracticalEvaluator();
  } catch (e) {
    console.error("[practical-worker]", e instanceof Error ? e.message : e);
    return 0;
  }
  let n = 0;
  for (; n < max; n++) {
    const job = await claimNextJob();
    if (!job) break;
    await processJob(job, provider);
  }
  return n;
}

/* ═══════════════════════════ Presentation ═══════════════════════════ */

export function presentScored(s: ReturnType<typeof scoreAiResult>) {
  return {
    totalScore: s.totalScore,
    lostPoints: s.lostPoints,
    passed: s.passed,
    needsManualReview: s.needsManualReview,
    evaluationStatus: s.ai.evaluation_status,
    uncertainty: s.ai.uncertainty,
    criteria: s.criteria,
    strengths: s.ai.strengths,
    issues: s.ai.issues,
    missingRequirements: s.ai.missing_requirements,
    improvementSuggestions: s.ai.improvement_suggestions,
    overallFeedback: s.ai.overall_feedback,
  };
}

/* ═══════════════════════════ Admin: submissions & review ═══════════════════════════ */

export async function listSubmissionsAdmin(params: { assignmentId?: string; courseId?: string; studentId?: string; status?: PracticalSubmissionStatus; page: number; pageSize: number }) {
  const where: Prisma.PracticalSubmissionWhereInput = {
    ...(params.assignmentId ? { assignmentId: params.assignmentId } : {}),
    ...(params.courseId ? { courseId: params.courseId } : {}),
    ...(params.studentId ? { studentId: params.studentId } : {}),
    ...(params.status ? { status: params.status } : {}),
  };
  const [total, rows] = await Promise.all([
    prisma.practicalSubmission.count({ where }),
    prisma.practicalSubmission.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (params.page - 1) * params.pageSize,
      take: params.pageSize,
      include: {
        student: { select: { id: true, fullName: true, email: true } },
        assignment: { select: { id: true, title: true, passThreshold: true } },
        version: { select: { version: true } },
        job: { select: { status: true, attempts: true, lastError: true, runAfter: true } },
        evaluations: { orderBy: { createdAt: "desc" } },
        reviews: { orderBy: { createdAt: "desc" } },
      },
    }),
  ]);
  return {
    total,
    page: params.page,
    pageSize: params.pageSize,
    items: rows.map((s) => ({
      id: s.id,
      attemptNo: s.attemptNo,
      status: s.status,
      finalScore: s.finalScore,
      createdAt: s.createdAt,
      fileName: s.originalFileName,
      student: s.student,
      assignment: s.assignment,
      version: s.version.version,
      job: s.job,
      evaluations: s.evaluations.map((e) => ({ id: e.id, provider: e.provider, model: e.model, isMock: e.isMock, totalScore: e.totalScore, passed: e.passed, needsManualReview: e.needsManualReview, createdAt: e.createdAt, result: e.resultJson, durationMs: e.durationMs, inputTokens: e.inputTokens, outputTokens: e.outputTokens })),
      reviews: s.reviews,
    })),
  };
}

/** Audited human review. Keeps the original AI evaluation untouched. */
export async function reviewSubmissionAdmin(submissionId: string, newScore: number, reason: string, actorId: string, req: Request) {
  const s = await prisma.practicalSubmission.findUnique({ where: { id: submissionId }, include: { version: true } });
  if (!s) throw new AppError("NOT_FOUND", "التسليم غير موجود.", 404);
  const newStatus = newScore > s.version.passThreshold ? PracticalSubmissionStatus.PASSED : PracticalSubmissionStatus.REVISION_REQUIRED;
  if (newStatus === PracticalSubmissionStatus.PASSED && (await isProfessionalCourse(s.courseId))) {
    throw new AppError("PROFESSIONAL_AUTOMATIC_ONLY", "النجاح في المسار المهني يصدر عن التقييم الآلي فقط. أعد جدولة التقييم أو اطلب من الطالب إعادة الرفع.", 409);
  }
  await prisma.$transaction([
    prisma.practicalReview.create({ data: { submissionId, reviewerId: actorId, previousScore: s.finalScore, newScore, newStatus, reason } }),
    prisma.practicalSubmission.update({ where: { id: submissionId }, data: { finalScore: newScore, status: newStatus } }),
    prisma.evaluationJob.updateMany({ where: { submissionId, status: { in: [EvaluationJobStatus.QUEUED, EvaluationJobStatus.FAILED] } }, data: { status: EvaluationJobStatus.SUCCEEDED, lastError: "SUPERSEDED_BY_MANUAL_REVIEW" } }),
  ]);
  await writeAuditLog({ actorId, action: "PRACTICAL_MANUAL_REVIEW", entityType: "PracticalSubmission", entityId: submissionId, severity: AuditLogSeverity.WARNING, beforeJson: { score: s.finalScore, status: s.status }, afterJson: { score: newScore, status: newStatus }, metadata: { reason }, req });
  await recordServerLearningEvent({ studentId: s.studentId, type: "ASSIGNMENT_MANUAL_REVIEW", courseId: s.courseId, actorId, source: LearningEventSource.ADMIN, metadata: { submissionId, newScore, newStatus } });
  await syncAutomaticQualificationSafe(s.courseId, [s.studentId]);
  return { id: submissionId, finalScore: newScore, status: newStatus };
}

export async function requeueSubmissionAdmin(submissionId: string, actorId: string, req: Request) {
  const s = await prisma.practicalSubmission.findUnique({ where: { id: submissionId } });
  if (!s) throw new AppError("NOT_FOUND", "التسليم غير موجود.", 404);
  if (s.status !== PracticalSubmissionStatus.PROCESSING_FAILED && s.status !== PracticalSubmissionStatus.MANUAL_REVIEW_REQUIRED) {
    throw new AppError("INVALID_STATE", "يمكن إعادة جدولة التسليمات المتعثرة فقط.", 409);
  }
  const hasEval = await prisma.practicalEvaluation.count({ where: { submissionId } });
  if (hasEval) throw new AppError("INVALID_STATE", "لهذا التسليم تقييم سابق؛ استخدم المراجعة اليدوية.", 409);
  await requeueSubmission(submissionId);
  await writeAuditLog({ actorId, action: "PRACTICAL_EVALUATION_REQUEUED", entityType: "PracticalSubmission", entityId: submissionId, req });
  return { id: submissionId, status: PracticalSubmissionStatus.QUEUED };
}

export async function evaluationOpsSummary() {
  const since = new Date(Date.now() - 30 * 86_400_000);
  const [jobs, evals, configured] = await Promise.all([
    prisma.evaluationJob.groupBy({ by: ["status"], _count: true }),
    prisma.practicalEvaluation.aggregate({
      where: { createdAt: { gte: since }, isMock: false },
      _count: true,
      _sum: { inputTokens: true, outputTokens: true, costMicroUsd: true },
      _avg: { durationMs: true },
    }),
    Promise.resolve(!!resolveSafe()),
  ]);
  return {
    aiConfigured: configured,
    provider: resolveSafe()?.name ?? null,
    jobs: Object.fromEntries(jobs.map((j) => [j.status, j._count])),
    last30Days: {
      evaluations: evals._count,
      inputTokens: evals._sum.inputTokens ?? 0,
      outputTokens: evals._sum.outputTokens ?? 0,
      estimatedCostUsd: (evals._sum.costMicroUsd ?? 0) / 1_000_000,
      avgDurationMs: Math.round(evals._avg.durationMs ?? 0),
    },
    gradingEnabled: await gradingEnabled(),
  };
}

/** Real (non-mock) evaluation possible right now: provider configured AND switched on by SUPER_ADMIN. Mock (non-prod) always available. */
export async function practicalAiAvailable(env = process.env): Promise<boolean> {
  let p: PracticalEvaluatorProvider | null = null;
  try {
    p = resolvePracticalEvaluator(env);
  } catch {
    return false;
  }
  if (!p) return false;
  return p.name.startsWith("mock") || (await gradingEnabled());
}

function resolveSafe() {
  try {
    return resolvePracticalEvaluator();
  } catch {
    return null;
  }
}
