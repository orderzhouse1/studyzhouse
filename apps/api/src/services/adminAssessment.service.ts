import {
  AssessmentAttemptStatus,
  AssessmentGradingSource,
  AssessmentDeliveryMode,
  AssessmentQuestionType,
  AssessmentScope,
  EnrollmentCompletionSource,
  EnrollmentStatus,
  type Assessment,
  type AssessmentChoice,
  type AssessmentQuestion,
  type Prisma,
} from "@prisma/client";

import type {
  AdminAssessmentAttemptsQuery,
  AdminAssessmentChoiceCreateBody,
  AdminAssessmentChoicePatchBody,
  AdminAssessmentConfigBody,
  AdminAssessmentOverrideBody,
  AdminAssessmentPatchBody,
  AdminAssessmentQuestionCreateBody,
  AdminAssessmentQuestionPatchBody,
  AdminAssessmentReorderBody,
  AdminCourseFinalUpsertBody,
  AdminLessonQuizUpsertBody,
} from "@studyhouse/shared";

import {
  adminAssignmentFileViews,
  hasDownloadableAssignmentFiles,
  loadAssignmentFileState,
  type AssignmentFileState,
  type LegacyAssignmentMeta,
} from "../lib/assessmentAssignmentFiles.js";
import {
  type AssessmentAssignmentPdfMeta,
  describeAssessmentAssignmentPdf,
} from "../lib/assessmentAssignmentPdfStorage.js";
import { AppError } from "../lib/AppError.js";
import { prismaSkipTake } from "../lib/pagination.js";
import { prisma } from "../lib/prisma.js";
import { ensureCertificateAfterCourseCompletion } from "./certificate.service.js";
import { withAssessmentSchemaReady } from "./studentAssessment.service.js";
import { syncAutomaticQualificationSafe } from "./qualification.service.js";
import { writeAuditLog } from "./audit.service.js";
import type { Request } from "express";

const SUPPORTED_OBJECTIVE_TYPES = new Set<AssessmentQuestionType>([
  AssessmentQuestionType.MULTIPLE_CHOICE_SINGLE,
  AssessmentQuestionType.TRUE_FALSE,
]);

type ChoiceRow = Pick<
  AssessmentChoice,
  "id" | "choiceText" | "isCorrect" | "sortOrder" | "questionId"
>;

type QuestionWithChoices = AssessmentQuestion & { choices: ChoiceRow[] };

type AssessmentDetail = Assessment & {
  questions: QuestionWithChoices[];
  _count?: { attempts: number };
};

export type AssessmentEnableValidation = {
  ok: boolean;
  errors: string[];
  activeQuestionCount: number;
  totalPoints: number;
};

function mapChoiceAdmin(c: ChoiceRow) {
  return {
    id: c.id,
    questionId: c.questionId,
    choiceText: c.choiceText,
    isCorrect: c.isCorrect,
    sortOrder: c.sortOrder,
  };
}

function mapQuestionAdmin(q: QuestionWithChoices) {
  return {
    id: q.id,
    assessmentId: q.assessmentId,
    questionText: q.questionText,
    questionType: q.questionType,
    points: q.points,
    sortOrder: q.sortOrder,
    isActive: q.isActive,
    explanation: q.explanation,
    choices: q.choices
      .slice()
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map(mapChoiceAdmin),
  };
}

function mapAssessmentAdmin(
  a: Assessment & {
    questions?: QuestionWithChoices[];
    _count?: { attempts: number };
  },
) {
  const pdfStatus = describeAssessmentAssignmentPdf(a);
  return {
    id: a.id,
    courseId: a.courseId,
    lessonId: a.lessonId,
    scope: a.scope,
    deliveryMode: a.deliveryMode,
    title: a.title,
    description: a.description,
    isEnabled: a.isEnabled,
    passingScore: a.passingScore,
    maxAttempts: a.maxAttempts,
    timeLimitMinutes: a.timeLimitMinutes,
    randomizeQuestions: a.randomizeQuestions,
    randomizeChoices: a.randomizeChoices,
    showResultImmediately: a.showResultImmediately,
    allowAnswerReview: a.allowAnswerReview,
    blocksLessonCompletion: a.blocksLessonCompletion,
    isRequiredForCourseProgress: a.isRequiredForCourseProgress,
    assignmentPdfOriginalName: a.assignmentPdfOriginalName,
    assignmentPdfUploadedAt: a.assignmentPdfUploadedAt?.toISOString() ?? null,
    assignmentPdfSize: a.assignmentPdfSize,
    assignmentPdfProvider: a.assignmentPdfProvider,
    assignmentInstructions: a.assignmentInstructions,
    selfEvaluationEnabled: a.selfEvaluationEnabled,
    requiresStudentConfirmation: a.requiresStudentConfirmation,
    geminiEvaluationEnabled: a.geminiEvaluationEnabled,
    geminiMaxEvaluationsPerStudent: a.geminiMaxEvaluationsPerStudent,
    assignmentPdfStatus: pdfStatus,
    hasAssignmentPdf: pdfStatus === "available",
    createdAt: a.createdAt.toISOString(),
    updatedAt: a.updatedAt.toISOString(),
    attemptsCount: a._count?.attempts ?? undefined,
    questions: a.questions
      ? a.questions
          .slice()
          .sort((x, y) => x.sortOrder - y.sortOrder)
          .map(mapQuestionAdmin)
      : undefined,
  };
}

const detailInclude = {
  questions: {
    orderBy: { sortOrder: "asc" as const },
    include: {
      choices: { orderBy: { sortOrder: "asc" as const } },
    },
  },
  _count: { select: { attempts: true } },
} satisfies Prisma.AssessmentInclude;

export function validatePdfAssignmentForEnable(
  assessment: AssessmentAssignmentPdfMeta & { id?: string },
  fileState?: AssignmentFileState,
): AssessmentEnableValidation {
  const errors: string[] = [];
  if (fileState && (fileState.hasAnyRows || fileState.active.length > 0)) {
    const legacy: LegacyAssignmentMeta = {
      id: assessment.id ?? "",
      ...assessment,
    };
    if (!hasDownloadableAssignmentFiles(legacy, fileState.active, fileState.hasAnyRows)) {
      const views = adminAssignmentFileViews(
        legacy,
        fileState.active,
        fileState.hasAnyRows,
      );
      errors.push(
        views.some((file) => file.status === "missing")
          ? "ملف الاختبار غير متوفر حالياً، يرجى إعادة رفع الملف."
          : "يجب رفع ملف PDF للاختبار قبل التفعيل.",
      );
    }
  } else {
    const status = describeAssessmentAssignmentPdf(assessment);
    if (status === "none") {
      errors.push("يجب رفع ملف PDF للاختبار قبل التفعيل.");
    } else if (status === "missing") {
      errors.push("ملف الاختبار غير متوفر حالياً، يرجى إعادة رفع الملف.");
    }
  }
  return {
    ok: errors.length === 0,
    errors,
    activeQuestionCount: 0,
    totalPoints: 0,
  };
}

async function pdfEnableValidation(assessment: Assessment) {
  const state = await loadAssignmentFileState(assessment.id);
  return validatePdfAssignmentForEnable(assessment, state);
}

export function validateAssessmentStructureForEnable(
  assessment: Pick<Assessment, "passingScore">,
  questions: Array<{
    isActive: boolean;
    points: number;
    questionType: AssessmentQuestionType;
    choices: Array<{ isCorrect: boolean }>;
  }>,
): AssessmentEnableValidation {
  const errors: string[] = [];
  const active = questions.filter((q) => q.isActive);

  if (active.length === 0) {
    errors.push("يجب وجود سؤال واحد مفعّل على الأقل.");
  }

  let totalPoints = 0;
  for (const q of active) {
    totalPoints += q.points;

    if (!SUPPORTED_OBJECTIVE_TYPES.has(q.questionType)) {
      errors.push(
        `نوع السؤال ${q.questionType} غير مدعوم للتفعيل في هذه المرحلة.`,
      );
      continue;
    }

    if (q.choices.length < 2) {
      errors.push("كل سؤال موضوعي يحتاج خيارين على الأقل.");
      continue;
    }

    const correctCount = q.choices.filter((c) => c.isCorrect).length;
    if (correctCount !== 1) {
      errors.push(
        "أسئلة الاختيار من متعدد وصح/خطأ تحتاج خياراً صحيحاً واحداً بالضبط.",
      );
    }
  }

  if (totalPoints <= 0 && active.length > 0) {
    errors.push("مجموع درجات الأسئلة يجب أن يكون أكبر من صفر.");
  }

  if (assessment.passingScore < 0 || assessment.passingScore > 100) {
    errors.push("درجة النجاح يجب أن تكون بين 0 و 100.");
  }

  return {
    ok: errors.length === 0,
    errors: [...new Set(errors)],
    activeQuestionCount: active.length,
    totalPoints,
  };
}

async function assertCourseExists(courseId: string) {
  const course = await prisma.course.findUnique({
    where: { id: courseId },
    select: { id: true, createdById: true, title: true },
  });
  if (!course) {
    throw new AppError("NOT_FOUND", "الكورس غير موجود.", 404);
  }
  return course;
}

async function loadAssessmentDetail(
  assessmentId: string,
): Promise<AssessmentDetail> {
  const assessment = await prisma.assessment.findUnique({
    where: { id: assessmentId },
    include: detailInclude,
  });
  if (!assessment) {
    throw new AppError("NOT_FOUND", "التقييم غير موجود.", 404);
  }
  return assessment;
}

async function countAttempts(assessmentId: string): Promise<number> {
  return prisma.assessmentAttempt.count({ where: { assessmentId } });
}

async function countAnswersForQuestion(questionId: string): Promise<number> {
  return prisma.assessmentAnswer.count({ where: { questionId } });
}

async function countAnswersForChoice(choiceId: string): Promise<number> {
  // selectedChoiceIds is Json — use string contains as best-effort without raw SQL.
  // Prefer blocking only when answers reference the question; choice-level exact
  // match is approximate. We block choice delete if the parent question has answers.
  const choice = await prisma.assessmentChoice.findUnique({
    where: { id: choiceId },
    select: { questionId: true },
  });
  if (!choice) return 0;
  return countAnswersForQuestion(choice.questionId);
}

function configToData(
  body: AdminAssessmentConfigBody | AdminAssessmentPatchBody,
  defaults?: { title?: string },
): {
  title?: string;
  description?: string | null;
  passingScore?: number;
  maxAttempts?: number;
  timeLimitMinutes?: number | null;
  randomizeQuestions?: boolean;
  randomizeChoices?: boolean;
  showResultImmediately?: boolean;
  allowAnswerReview?: boolean;
  blocksLessonCompletion?: boolean;
  isRequiredForCourseProgress?: boolean;
  deliveryMode?: AssessmentDeliveryMode;
  assignmentInstructions?: string | null;
  selfEvaluationEnabled?: boolean;
  requiresStudentConfirmation?: boolean;
  geminiEvaluationEnabled?: boolean;
  geminiMaxEvaluationsPerStudent?: number;
} {
  const data: {
    title?: string;
    description?: string | null;
    passingScore?: number;
    maxAttempts?: number;
    timeLimitMinutes?: number | null;
    randomizeQuestions?: boolean;
    randomizeChoices?: boolean;
    showResultImmediately?: boolean;
    allowAnswerReview?: boolean;
    blocksLessonCompletion?: boolean;
    isRequiredForCourseProgress?: boolean;
    deliveryMode?: AssessmentDeliveryMode;
    assignmentInstructions?: string | null;
    selfEvaluationEnabled?: boolean;
    requiresStudentConfirmation?: boolean;
    geminiEvaluationEnabled?: boolean;
    geminiMaxEvaluationsPerStudent?: number;
  } = {};

  if (body.title !== undefined) data.title = body.title.trim();
  else if (defaults?.title) data.title = defaults.title;

  if (body.description !== undefined) data.description = body.description;
  if (body.passingScore !== undefined) data.passingScore = body.passingScore;
  if (body.maxAttempts !== undefined) data.maxAttempts = body.maxAttempts;
  if (body.timeLimitMinutes !== undefined) {
    data.timeLimitMinutes = body.timeLimitMinutes;
  }
  if (body.randomizeQuestions !== undefined) {
    data.randomizeQuestions = body.randomizeQuestions;
  }
  if (body.randomizeChoices !== undefined) {
    data.randomizeChoices = body.randomizeChoices;
  }
  if (body.showResultImmediately !== undefined) {
    data.showResultImmediately = body.showResultImmediately;
  }
  if (body.allowAnswerReview !== undefined) {
    data.allowAnswerReview = body.allowAnswerReview;
  }
  if (body.blocksLessonCompletion !== undefined) {
    data.blocksLessonCompletion = body.blocksLessonCompletion;
  }
  if (body.isRequiredForCourseProgress !== undefined) {
    data.isRequiredForCourseProgress = body.isRequiredForCourseProgress;
  }
  if (body.deliveryMode !== undefined) {
    data.deliveryMode = body.deliveryMode as AssessmentDeliveryMode;
  }
  if (body.assignmentInstructions !== undefined) {
    data.assignmentInstructions = body.assignmentInstructions;
  }
  if (body.selfEvaluationEnabled !== undefined) {
    data.selfEvaluationEnabled = body.selfEvaluationEnabled;
  }
  if (body.requiresStudentConfirmation !== undefined) {
    data.requiresStudentConfirmation = body.requiresStudentConfirmation;
  }
  if (body.geminiEvaluationEnabled !== undefined) {
    data.geminiEvaluationEnabled = body.geminiEvaluationEnabled;
  }
  if (body.geminiMaxEvaluationsPerStudent !== undefined) {
    data.geminiMaxEvaluationsPerStudent = body.geminiMaxEvaluationsPerStudent;
  }
  return data;
}

async function assertCanEnable(
  assessmentId: string,
  passingScore?: number,
): Promise<void> {
  const detail = await loadAssessmentDetail(assessmentId);
  if (detail.deliveryMode === AssessmentDeliveryMode.PDF_ASSIGNMENT) {
    const validation = await pdfEnableValidation(detail);
    if (!validation.ok) {
      throw new AppError(
        "ASSESSMENT_NOT_READY",
        "لا يمكن تفعيل التقييم: يجب رفع ملف PDF أولاً.",
        400,
        { errors: validation.errors, validation },
      );
    }
    return;
  }
  const validation = validateAssessmentStructureForEnable(
    {
      passingScore:
        passingScore !== undefined ? passingScore : detail.passingScore,
    },
    detail.questions,
  );
  if (!validation.ok) {
    throw new AppError(
      "ASSESSMENT_NOT_READY",
      "لا يمكن تفعيل التقييم: البنية غير مكتملة.",
      400,
      { errors: validation.errors, validation },
    );
  }
}

export async function listCourseAssessmentsAdmin(courseId: string) {
  await assertCourseExists(courseId);

  const rows = await prisma.assessment.findMany({
    where: { courseId },
    include: {
      _count: { select: { attempts: true, questions: true } },
    },
    orderBy: [{ scope: "asc" }, { createdAt: "asc" }],
  });

  return {
    courseId,
    items: rows.map((a) => ({
      ...mapAssessmentAdmin(a),
      questionsCount: a._count.questions,
      attemptsCount: a._count.attempts,
    })),
  };
}

export async function getAssessmentAdmin(assessmentId: string) {
  const detail = await loadAssessmentDetail(assessmentId);
  const validation =
    detail.deliveryMode === AssessmentDeliveryMode.PDF_ASSIGNMENT
      ? await pdfEnableValidation(detail)
      : validateAssessmentStructureForEnable(detail, detail.questions);
  return {
    assessment: mapAssessmentAdmin(detail),
    enableValidation: validation,
  };
}

export async function upsertCourseFinalAdmin(
  courseId: string,
  body: AdminCourseFinalUpsertBody,
) {
  return withAssessmentSchemaReady(async () => {
  await assertCourseExists(courseId);

  const existing = await prisma.assessment.findFirst({
    where: { courseId, scope: AssessmentScope.COURSE_FINAL },
  });

  const title =
    body.title?.trim() ||
    existing?.title ||
    "الامتحان النهائي";

  if (body.isEnabled === true) {
    if (!existing) {
      throw new AppError(
        "ASSESSMENT_NOT_READY",
        "لا يمكن تفعيل امتحان نهائي جديد قبل إضافة الأسئلة.",
        400,
      );
    }
    await assertCanEnable(existing.id, body.passingScore);
  }

  if (existing) {
    const updated = await prisma.assessment.update({
      where: { id: existing.id },
      data: {
        ...configToData(body, { title }),
        lessonId: null,
        scope: AssessmentScope.COURSE_FINAL,
        ...(body.isEnabled !== undefined ? { isEnabled: body.isEnabled } : {}),
      },
      include: detailInclude,
    });
    return { created: false, assessment: mapAssessmentAdmin(updated) };
  }

  // Create — never create already enabled without questions
  if (body.isEnabled === true) {
    throw new AppError(
      "ASSESSMENT_NOT_READY",
      "لا يمكن إنشاء وتفعيل التقييم في نفس الخطوة بدون أسئلة.",
      400,
    );
  }

  try {
    const created = await prisma.assessment.create({
      data: {
        courseId,
        lessonId: null,
        scope: AssessmentScope.COURSE_FINAL,
        deliveryMode:
          (body.deliveryMode as AssessmentDeliveryMode | undefined) ??
          AssessmentDeliveryMode.QUIZ,
        title,
        description: body.description ?? null,
        passingScore: body.passingScore ?? 70,
        maxAttempts: body.maxAttempts ?? 3,
        timeLimitMinutes: body.timeLimitMinutes ?? null,
        randomizeQuestions: body.randomizeQuestions ?? false,
        randomizeChoices: body.randomizeChoices ?? false,
        showResultImmediately: body.showResultImmediately ?? true,
        allowAnswerReview: body.allowAnswerReview ?? false,
        blocksLessonCompletion: body.blocksLessonCompletion ?? true,
        isRequiredForCourseProgress: body.isRequiredForCourseProgress ?? true,
        assignmentInstructions: body.assignmentInstructions ?? null,
        selfEvaluationEnabled: body.selfEvaluationEnabled ?? true,
        requiresStudentConfirmation: body.requiresStudentConfirmation ?? false,
        isEnabled: false,
      },
      include: detailInclude,
    });
    return { created: true, assessment: mapAssessmentAdmin(created) };
  } catch (err) {
    if (
      err instanceof Error &&
      "code" in err &&
      (err as { code?: string }).code === "P2002"
    ) {
      throw new AppError(
        "DUPLICATE_COURSE_FINAL",
        "يوجد امتحان نهائي لهذا الكورس مسبقاً.",
        409,
      );
    }
    throw err;
  }
  });
}

export async function upsertLessonQuizAdmin(
  lessonId: string,
  body: AdminLessonQuizUpsertBody,
) {
  return withAssessmentSchemaReady(async () => {
  const lesson = await prisma.lesson.findUnique({
    where: { id: lessonId },
    select: { id: true, courseId: true, title: true },
  });
  if (!lesson) {
    throw new AppError("NOT_FOUND", "الدرس غير موجود.", 404);
  }

  const existing = await prisma.assessment.findFirst({
    where: {
      lessonId: lesson.id,
      scope: AssessmentScope.LESSON_QUIZ,
    },
  });

  const title =
    body.title?.trim() || existing?.title || `اختبار: ${lesson.title}`;

  if (body.isEnabled === true) {
    if (!existing) {
      throw new AppError(
        "ASSESSMENT_NOT_READY",
        "لا يمكن تفعيل اختبار درس جديد قبل إضافة الأسئلة.",
        400,
      );
    }
    await assertCanEnable(existing.id, body.passingScore);
  }

  if (existing) {
    if (existing.courseId !== lesson.courseId) {
      throw new AppError(
        "ASSESSMENT_INVALID",
        "اختبار الدرس لا ينتمي لنفس الكورس.",
        400,
      );
    }
    const updated = await prisma.assessment.update({
      where: { id: existing.id },
      data: {
        ...configToData(body, { title }),
        courseId: lesson.courseId,
        lessonId: lesson.id,
        scope: AssessmentScope.LESSON_QUIZ,
        ...(body.isEnabled !== undefined ? { isEnabled: body.isEnabled } : {}),
      },
      include: detailInclude,
    });
    return {
      created: false,
      assessment: mapAssessmentAdmin(updated),
      courseId: lesson.courseId,
    };
  }

  if (body.isEnabled === true) {
    throw new AppError(
      "ASSESSMENT_NOT_READY",
      "لا يمكن إنشاء وتفعيل التقييم في نفس الخطوة بدون أسئلة.",
      400,
    );
  }

  try {
    const created = await prisma.assessment.create({
      data: {
        courseId: lesson.courseId,
        lessonId: lesson.id,
        scope: AssessmentScope.LESSON_QUIZ,
        deliveryMode:
          (body.deliveryMode as AssessmentDeliveryMode | undefined) ??
          AssessmentDeliveryMode.QUIZ,
        title,
        description: body.description ?? null,
        passingScore: body.passingScore ?? 70,
        maxAttempts: body.maxAttempts ?? 3,
        timeLimitMinutes: body.timeLimitMinutes ?? null,
        randomizeQuestions: body.randomizeQuestions ?? false,
        randomizeChoices: body.randomizeChoices ?? false,
        showResultImmediately: body.showResultImmediately ?? true,
        allowAnswerReview: body.allowAnswerReview ?? false,
        blocksLessonCompletion: body.blocksLessonCompletion ?? true,
        isRequiredForCourseProgress: body.isRequiredForCourseProgress ?? true,
        assignmentInstructions: body.assignmentInstructions ?? null,
        selfEvaluationEnabled: body.selfEvaluationEnabled ?? true,
        requiresStudentConfirmation: body.requiresStudentConfirmation ?? false,
        isEnabled: false,
      },
      include: detailInclude,
    });
    return {
      created: true,
      assessment: mapAssessmentAdmin(created),
      courseId: lesson.courseId,
    };
  } catch (err) {
    if (
      err instanceof Error &&
      "code" in err &&
      (err as { code?: string }).code === "P2002"
    ) {
      throw new AppError(
        "DUPLICATE_LESSON_QUIZ",
        "يوجد اختبار لهذا الدرس مسبقاً.",
        409,
      );
    }
    throw err;
  }
  });
}

export async function patchAssessmentAdmin(
  assessmentId: string,
  body: AdminAssessmentPatchBody,
) {
  const existing = await loadAssessmentDetail(assessmentId);

  if (body.isEnabled === true) {
    await assertCanEnable(assessmentId, body.passingScore);
  }

  // Safe edits only when attempts exist: allow config tweaks, block scope/lesson moves (not in patch schema).
  const attemptsCount = existing._count?.attempts ?? (await countAttempts(assessmentId));
  if (attemptsCount > 0) {
    // Still allow metadata/config updates; do not delete attempts.
  }

  const updated = await prisma.assessment.update({
    where: { id: assessmentId },
    data: {
      ...configToData(body),
      ...(body.isEnabled !== undefined ? { isEnabled: body.isEnabled } : {}),
    },
    include: detailInclude,
  });

  return {
    assessment: mapAssessmentAdmin(updated),
    attemptsCount,
    note:
      attemptsCount > 0
        ? "توجد محاولات طلاب سابقة؛ تم تحديث الإعدادات دون حذف المحاولات."
        : null,
  };
}

export async function setAssessmentStatusAdmin(
  assessmentId: string,
  isEnabled: boolean,
) {
  await loadAssessmentDetail(assessmentId);

  if (isEnabled) {
    await assertCanEnable(assessmentId);
  }

  const updated = await prisma.assessment.update({
    where: { id: assessmentId },
    data: { isEnabled },
    include: detailInclude,
  });

  return { assessment: mapAssessmentAdmin(updated) };
}

export async function createQuestionAdmin(
  assessmentId: string,
  body: AdminAssessmentQuestionCreateBody,
) {
  const assessment = await loadAssessmentDetail(assessmentId);

  if (!SUPPORTED_OBJECTIVE_TYPES.has(body.questionType as AssessmentQuestionType)) {
    throw new AppError(
      "UNSUPPORTED_QUESTION_TYPE",
      "نوع السؤال غير مدعوم في هذه المرحلة.",
      400,
    );
  }

  if (body.choices && body.choices.length > 0) {
    const correct = body.choices.filter((c) => c.isCorrect).length;
    if (correct !== 1) {
      throw new AppError(
        "INVALID_CHOICES",
        "يجب تحديد خيار صحيح واحد بالضبط عند الإنشاء.",
        400,
      );
    }
    if (
      (body.questionType === "TRUE_FALSE" ||
        body.questionType === "MULTIPLE_CHOICE_SINGLE") &&
      body.choices.length < 2
    ) {
      throw new AppError(
        "INVALID_CHOICES",
        "الأسئلة الموضوعية تحتاج خيارين على الأقل.",
        400,
      );
    }
  }

  const maxOrder = assessment.questions.reduce(
    (m, q) => Math.max(m, q.sortOrder),
    -1,
  );

  const created = await prisma.assessmentQuestion.create({
    data: {
      assessmentId,
      questionText: body.questionText.trim(),
      questionType: body.questionType as AssessmentQuestionType,
      points: body.points ?? 1,
      sortOrder: body.sortOrder ?? maxOrder + 1,
      explanation: body.explanation ?? null,
      isActive: body.isActive ?? true,
      ...(body.choices
        ? {
            choices: {
              create: body.choices.map((c, idx) => ({
                choiceText: c.choiceText.trim(),
                isCorrect: c.isCorrect ?? false,
                sortOrder: c.sortOrder ?? idx,
              })),
            },
          }
        : body.questionType === "TRUE_FALSE"
          ? {
              choices: {
                create: [
                  { choiceText: "صح", isCorrect: false, sortOrder: 0 },
                  { choiceText: "خطأ", isCorrect: false, sortOrder: 1 },
                ],
              },
            }
          : {}),
    },
    include: { choices: { orderBy: { sortOrder: "asc" } } },
  });

  // If enabling was on and structure broken, auto-disable is safer — leave as-is.
  if (assessment.isEnabled) {
    const detail = await loadAssessmentDetail(assessmentId);
    const validation = validateAssessmentStructureForEnable(
      detail,
      detail.questions,
    );
    if (!validation.ok) {
      await prisma.assessment.update({
        where: { id: assessmentId },
        data: { isEnabled: false },
      });
    }
  }

  return { question: mapQuestionAdmin(created) };
}

export async function patchQuestionAdmin(
  questionId: string,
  body: AdminAssessmentQuestionPatchBody,
) {
  const question = await prisma.assessmentQuestion.findUnique({
    where: { id: questionId },
    include: { choices: true, assessment: true },
  });
  if (!question) {
    throw new AppError("NOT_FOUND", "السؤال غير موجود.", 404);
  }

  if (
    body.questionType !== undefined &&
    !SUPPORTED_OBJECTIVE_TYPES.has(body.questionType as AssessmentQuestionType)
  ) {
    throw new AppError(
      "UNSUPPORTED_QUESTION_TYPE",
      "نوع السؤال غير مدعوم في هذه المرحلة.",
      400,
    );
  }

  const answerCount = await countAnswersForQuestion(questionId);
  if (answerCount > 0 && body.questionType !== undefined) {
    throw new AppError(
      "QUESTION_HAS_ANSWERS",
      "لا يمكن تغيير نوع سؤال مرتبط بإجابات طلاب. عطّل السؤال بدلاً من ذلك.",
      409,
    );
  }

  const updated = await prisma.assessmentQuestion.update({
    where: { id: questionId },
    data: {
      ...(body.questionText !== undefined
        ? { questionText: body.questionText.trim() }
        : {}),
      ...(body.questionType !== undefined
        ? { questionType: body.questionType as AssessmentQuestionType }
        : {}),
      ...(body.points !== undefined ? { points: body.points } : {}),
      ...(body.sortOrder !== undefined ? { sortOrder: body.sortOrder } : {}),
      ...(body.explanation !== undefined
        ? { explanation: body.explanation }
        : {}),
      ...(body.isActive !== undefined ? { isActive: body.isActive } : {}),
    },
    include: { choices: { orderBy: { sortOrder: "asc" } } },
  });

  if (question.assessment.isEnabled) {
    const detail = await loadAssessmentDetail(question.assessmentId);
    const validation = validateAssessmentStructureForEnable(
      detail,
      detail.questions,
    );
    if (!validation.ok) {
      await prisma.assessment.update({
        where: { id: question.assessmentId },
        data: { isEnabled: false },
      });
    }
  }

  return {
    question: mapQuestionAdmin(updated),
    softNote:
      answerCount > 0
        ? "توجد إجابات مرتبطة؛ يُفضّل التعطيل (isActive=false) بدل الحذف."
        : null,
  };
}

export async function deleteQuestionAdmin(questionId: string) {
  return withAssessmentSchemaReady(async () => {
    const question = await prisma.assessmentQuestion.findUnique({
      where: { id: questionId },
      include: { assessment: true, choices: true },
    });
    if (!question) {
      throw new AppError("NOT_FOUND", "السؤال غير موجود.", 404);
    }

    // Soft delete only — never hard-delete question rows in Phase 3B.
    const soft = await prisma.assessmentQuestion.update({
      where: { id: questionId },
      data: { isActive: false },
      include: { choices: { orderBy: { sortOrder: "asc" } } },
    });

    if (question.assessment.isEnabled) {
      const detail = await loadAssessmentDetail(question.assessmentId);
      const validation = validateAssessmentStructureForEnable(
        detail,
        detail.questions,
      );
      if (!validation.ok) {
        await prisma.assessment.update({
          where: { id: question.assessmentId },
          data: { isEnabled: false },
        });
      }
    }

    return {
      deleted: false,
      softDisabled: true,
      question: mapQuestionAdmin(soft),
      message: "تم تعطيل السؤال (isActive=false) دون حذف نهائي.",
    };
  });
}

export async function createChoiceAdmin(
  questionId: string,
  body: AdminAssessmentChoiceCreateBody,
) {
  const question = await prisma.assessmentQuestion.findUnique({
    where: { id: questionId },
    include: { choices: true },
  });
  if (!question) {
    throw new AppError("NOT_FOUND", "السؤال غير موجود.", 404);
  }

  if (body.isCorrect === true) {
    await prisma.assessmentChoice.updateMany({
      where: { questionId, isCorrect: true },
      data: { isCorrect: false },
    });
  }

  const maxOrder = question.choices.reduce(
    (m, c) => Math.max(m, c.sortOrder),
    -1,
  );

  const created = await prisma.assessmentChoice.create({
    data: {
      questionId,
      choiceText: body.choiceText.trim(),
      isCorrect: body.isCorrect ?? false,
      sortOrder: body.sortOrder ?? maxOrder + 1,
    },
  });

  return { choice: mapChoiceAdmin(created) };
}

export async function patchChoiceAdmin(
  choiceId: string,
  body: AdminAssessmentChoicePatchBody,
) {
  const choice = await prisma.assessmentChoice.findUnique({
    where: { id: choiceId },
  });
  if (!choice) {
    throw new AppError("NOT_FOUND", "الخيار غير موجود.", 404);
  }

  if (body.isCorrect === true) {
    await prisma.assessmentChoice.updateMany({
      where: { questionId: choice.questionId, isCorrect: true },
      data: { isCorrect: false },
    });
  }

  const updated = await prisma.assessmentChoice.update({
    where: { id: choiceId },
    data: {
      ...(body.choiceText !== undefined
        ? { choiceText: body.choiceText.trim() }
        : {}),
      ...(body.isCorrect !== undefined ? { isCorrect: body.isCorrect } : {}),
      ...(body.sortOrder !== undefined ? { sortOrder: body.sortOrder } : {}),
    },
  });

  return { choice: mapChoiceAdmin(updated) };
}

export async function deleteChoiceAdmin(choiceId: string) {
  const choice = await prisma.assessmentChoice.findUnique({
    where: { id: choiceId },
    include: {
      question: { include: { assessment: true, choices: true } },
    },
  });
  if (!choice) {
    throw new AppError("NOT_FOUND", "الخيار غير موجود.", 404);
  }

  const answerCount = await countAnswersForChoice(choiceId);
  if (answerCount > 0) {
    throw new AppError(
      "CHOICE_HAS_ANSWERS",
      "لا يمكن حذف خيار لسؤال مرتبط بإجابات طلاب. عدّل النص أو صحّح الخيار الصحيح دون حذف.",
      409,
    );
  }

  if (choice.question.choices.length <= 2) {
    throw new AppError(
      "MIN_CHOICES",
      "لا يمكن حذف الخيار؛ يجب الإبقاء على خيارين على الأقل للأسئلة الموضوعية.",
      400,
    );
  }

  await prisma.assessmentChoice.delete({ where: { id: choiceId } });

  if (choice.question.assessment.isEnabled) {
    const detail = await loadAssessmentDetail(choice.question.assessmentId);
    const validation = validateAssessmentStructureForEnable(
      detail,
      detail.questions,
    );
    if (!validation.ok) {
      await prisma.assessment.update({
        where: { id: choice.question.assessmentId },
        data: { isEnabled: false },
      });
    }
  }

  return { deleted: true, choiceId };
}

export async function reorderAssessmentAdmin(
  assessmentId: string,
  body: AdminAssessmentReorderBody,
) {
  const detail = await loadAssessmentDetail(assessmentId);
  const questionIds = new Set(detail.questions.map((q) => q.id));

  for (const id of body.orderedQuestionIds) {
    if (!questionIds.has(id)) {
      throw new AppError(
        "INVALID_REORDER",
        "معرّف سؤال غير تابع لهذا التقييم.",
        400,
      );
    }
  }

  await prisma.$transaction(async (tx) => {
    for (let i = 0; i < body.orderedQuestionIds.length; i++) {
      await tx.assessmentQuestion.update({
        where: { id: body.orderedQuestionIds[i]! },
        data: { sortOrder: i },
      });
    }

    if (body.choiceOrders) {
      for (const [questionId, orderedChoiceIds] of Object.entries(
        body.choiceOrders,
      )) {
        if (!questionIds.has(questionId)) {
          throw new AppError(
            "INVALID_REORDER",
            "ترتيب خيارات لسؤال غير تابع للتقييم.",
            400,
          );
        }
        const q = detail.questions.find((x) => x.id === questionId)!;
        const choiceSet = new Set(q.choices.map((c) => c.id));
        for (const cid of orderedChoiceIds) {
          if (!choiceSet.has(cid)) {
            throw new AppError(
              "INVALID_REORDER",
              "خيار غير تابع للسؤال المحدد.",
              400,
            );
          }
        }
        for (let i = 0; i < orderedChoiceIds.length; i++) {
          await tx.assessmentChoice.update({
            where: { id: orderedChoiceIds[i]! },
            data: { sortOrder: i },
          });
        }
      }
    }
  });

  const refreshed = await loadAssessmentDetail(assessmentId);
  return { assessment: mapAssessmentAdmin(refreshed) };
}

/** Reject creating COURSE_FINAL with a lessonId or LESSON_QUIZ without lesson — used by tests. */
export function assertScopeConsistency(input: {
  scope: AssessmentScope;
  courseId: string;
  lessonId: string | null;
}): void {
  if (input.scope === AssessmentScope.COURSE_FINAL && input.lessonId != null) {
    throw new AppError(
      "ASSESSMENT_INVALID",
      "الامتحان النهائي يجب ألا يرتبط بدرس.",
      400,
    );
  }
  if (input.scope === AssessmentScope.LESSON_QUIZ && !input.lessonId) {
    throw new AppError(
      "ASSESSMENT_INVALID",
      "اختبار الدرس يجب أن يرتبط بدرس.",
      400,
    );
  }
  if (!input.courseId) {
    throw new AppError(
      "ASSESSMENT_INVALID",
      "معرّف الكورس مطلوب.",
      400,
    );
  }
}

function mapAttemptAdminSummary(a: {
  id: string;
  assessmentId: string;
  courseId: string;
  lessonId: string | null;
  studentId: string;
  enrollmentId: string;
  attemptNumber: number;
  status: AssessmentAttemptStatus;
  startedAt: Date;
  submittedAt: Date | null;
  expiresAt: Date | null;
  gradedAt: Date | null;
  score: number | null;
  passed: boolean | null;
  student?: { id: string; fullName: string; email: string } | null;
}) {
  return {
    id: a.id,
    assessmentId: a.assessmentId,
    courseId: a.courseId,
    lessonId: a.lessonId,
    studentId: a.studentId,
    enrollmentId: a.enrollmentId,
    attemptNumber: a.attemptNumber,
    status: a.status,
    startedAt: a.startedAt.toISOString(),
    submittedAt: a.submittedAt?.toISOString() ?? null,
    expiresAt: a.expiresAt?.toISOString() ?? null,
    gradedAt: a.gradedAt?.toISOString() ?? null,
    score: a.score,
    passed: a.passed,
    student: a.student
      ? {
          id: a.student.id,
          fullName: a.student.fullName,
          email: a.student.email,
        }
      : null,
  };
}

export async function getCourseFinalAssessmentAdmin(courseId: string) {
  return withAssessmentSchemaReady(async () => {
    await assertCourseExists(courseId);
    const assessment = await prisma.assessment.findFirst({
      where: { courseId, scope: AssessmentScope.COURSE_FINAL },
      include: {
        ...detailInclude,
        _count: { select: { attempts: true, questions: true } },
      },
    });
    if (!assessment) {
      return {
        assessment: null,
        questionCount: 0,
        activeQuestionCount: 0,
        attemptsCount: 0,
        enableValidation: null,
      };
    }
    const activeQuestionCount = assessment.questions.filter(
      (q) => q.isActive,
    ).length;
    const validation =
      assessment.deliveryMode === AssessmentDeliveryMode.PDF_ASSIGNMENT
        ? await pdfEnableValidation(assessment)
        : validateAssessmentStructureForEnable(
            assessment,
            assessment.questions,
          );
    return {
      assessment: mapAssessmentAdmin(assessment),
      questionCount: assessment._count.questions,
      activeQuestionCount,
      attemptsCount: assessment._count.attempts,
      enableValidation: validation,
    };
  });
}

export async function getLessonAssessmentAdmin(lessonId: string) {
  return withAssessmentSchemaReady(async () => {
    const lesson = await prisma.lesson.findUnique({
      where: { id: lessonId },
      select: { id: true, courseId: true, title: true },
    });
    if (!lesson) {
      throw new AppError("NOT_FOUND", "الدرس غير موجود.", 404);
    }
    const assessment = await prisma.assessment.findFirst({
      where: {
        lessonId: lesson.id,
        scope: AssessmentScope.LESSON_QUIZ,
      },
      include: {
        ...detailInclude,
        _count: { select: { attempts: true, questions: true } },
      },
    });
    if (!assessment) {
      return {
        lessonId: lesson.id,
        courseId: lesson.courseId,
        assessment: null,
        questionCount: 0,
        activeQuestionCount: 0,
        attemptsCount: 0,
        enableValidation: null,
      };
    }
    const activeQuestionCount = assessment.questions.filter(
      (q) => q.isActive,
    ).length;
    return {
      lessonId: lesson.id,
      courseId: lesson.courseId,
      assessment: mapAssessmentAdmin(assessment),
      questionCount: assessment._count.questions,
      activeQuestionCount,
      attemptsCount: assessment._count.attempts,
      enableValidation:
        assessment.deliveryMode === AssessmentDeliveryMode.PDF_ASSIGNMENT
          ? await pdfEnableValidation(assessment)
          : validateAssessmentStructureForEnable(
              assessment,
              assessment.questions,
            ),
    };
  });
}

export async function listAssessmentQuestionsAdmin(assessmentId: string) {
  return withAssessmentSchemaReady(async () => {
    const detail = await loadAssessmentDetail(assessmentId);
    return {
      assessmentId,
      questions: detail.questions
        .slice()
        .sort((a, b) => a.sortOrder - b.sortOrder)
        .map(mapQuestionAdmin),
    };
  });
}

export async function listAssessmentAttemptsAdmin(
  assessmentId: string,
  query: AdminAssessmentAttemptsQuery,
) {
  return withAssessmentSchemaReady(async () => {
    await loadAssessmentDetail(assessmentId);
    const { skip, take } = prismaSkipTake(query.page, query.pageSize);

    const where: Prisma.AssessmentAttemptWhereInput = {
      assessmentId,
      ...(query.studentId ? { studentId: query.studentId } : {}),
      ...(query.status
        ? { status: query.status as AssessmentAttemptStatus }
        : {}),
      ...(query.passed !== undefined ? { passed: query.passed } : {}),
      ...(query.dateFrom || query.dateTo
        ? {
            startedAt: {
              ...(query.dateFrom ? { gte: query.dateFrom } : {}),
              ...(query.dateTo ? { lte: query.dateTo } : {}),
            },
          }
        : {}),
    };

    const [total, rows] = await Promise.all([
      prisma.assessmentAttempt.count({ where }),
      prisma.assessmentAttempt.findMany({
        where,
        orderBy: [{ startedAt: "desc" }, { attemptNumber: "desc" }],
        skip,
        take,
        include: {
          student: { select: { id: true, fullName: true, email: true } },
        },
      }),
    ]);

    return {
      assessmentId,
      page: query.page,
      pageSize: query.pageSize,
      total,
      items: rows.map(mapAttemptAdminSummary),
    };
  });
}

export async function getAssessmentAttemptAdmin(attemptId: string) {
  return withAssessmentSchemaReady(async () => {
    const attempt = await prisma.assessmentAttempt.findUnique({
      where: { id: attemptId },
      include: {
        student: { select: { id: true, fullName: true, email: true } },
        answers: true,
        assessment: { include: detailInclude },
      },
    });
    if (!attempt) {
      throw new AppError("NOT_FOUND", "المحاولة غير موجودة.", 404);
    }

    const questionById = new Map(
      attempt.assessment.questions.map((q) => [q.id, q]),
    );

    return {
      attempt: mapAttemptAdminSummary(attempt),
      assessment: mapAssessmentAdmin(attempt.assessment),
      student: {
        id: attempt.student.id,
        fullName: attempt.student.fullName,
        email: attempt.student.email,
      },
      questions: attempt.assessment.questions
        .slice()
        .sort((a, b) => a.sortOrder - b.sortOrder)
        .map(mapQuestionAdmin),
      answers: attempt.answers.map((a) => {
        const q = questionById.get(a.questionId);
        return {
          questionId: a.questionId,
          selectedChoiceIds: a.selectedChoiceIds as string[],
          isCorrect: a.isCorrect,
          pointsAwarded: a.pointsAwarded,
          correctChoiceIds: q
            ? q.choices.filter((c) => c.isCorrect).map((c) => c.id)
            : [],
          explanation: q?.explanation ?? null,
        };
      }),
    };
  });
}

export async function overrideAssessmentAttemptAdmin(input: {
  attemptId: string;
  body: AdminAssessmentOverrideBody;
  actorId: string;
  req?: Request;
}) {
  return withAssessmentSchemaReady(async () => {
    const { attemptId, body, actorId, req } = input;
    const reason = body.reason.trim();
    if (reason.length < 5) {
      throw new AppError(
        "VALIDATION_ERROR",
        "سبب التعديل مطلوب ويجب أن يكون واضحاً.",
        400,
      );
    }

    if (body.action === "GRANT_EXTRA_ATTEMPT") {
      throw new AppError(
        "NOT_IMPLEMENTED",
        "منح محاولة إضافية غير مدعوم في مخطط v1 الحالي.",
        501,
      );
    }

    const attempt = await prisma.assessmentAttempt.findUnique({
      where: { id: attemptId },
      include: {
        assessment: { select: { id: true, scope: true, courseId: true } },
      },
    });
    if (!attempt) {
      throw new AppError("NOT_FOUND", "المحاولة غير موجودة.", 404);
    }

    const before = {
      status: attempt.status,
      score: attempt.score,
      passed: attempt.passed,
      enrollmentId: attempt.enrollmentId,
    };

    const now = new Date();
    let afterAttempt = attempt;
    let enrollmentUpdated: Record<string, unknown> | null = null;

    if (body.action === "CANCEL_ATTEMPT") {
      if (attempt.status !== AssessmentAttemptStatus.IN_PROGRESS) {
        throw new AppError(
          "ATTEMPT_NOT_IN_PROGRESS",
          "يمكن إلغاء المحاولات الجارية فقط.",
          400,
        );
      }
      afterAttempt = await prisma.assessmentAttempt.update({
        where: { id: attemptId },
        data: {
          status: AssessmentAttemptStatus.CANCELLED,
          gradedAt: now,
          passed: false,
        },
        include: {
          assessment: { select: { id: true, scope: true, courseId: true } },
        },
      });
    } else if (body.action === "MARK_FAILED") {
      afterAttempt = await prisma.assessmentAttempt.update({
        where: { id: attemptId },
        data: {
          status: AssessmentAttemptStatus.FAILED,
          passed: false,
          gradedAt: now,
          submittedAt: attempt.submittedAt ?? now,
        },
        include: {
          assessment: { select: { id: true, scope: true, courseId: true } },
        },
      });
    } else if (
      body.action === "MARK_PASSED" ||
      body.action === "MARK_COURSE_COMPLETED"
    ) {
      afterAttempt = await prisma.$transaction(async (tx) => {
        const updated = await tx.assessmentAttempt.update({
          where: { id: attemptId },
          data: {
            status: AssessmentAttemptStatus.PASSED,
            passed: true,
            gradingSource: AssessmentGradingSource.ADMIN_OVERRIDE,
            score: attempt.score ?? 100,
            gradedAt: now,
            submittedAt: attempt.submittedAt ?? now,
          },
          include: {
            assessment: { select: { id: true, scope: true, courseId: true } },
          },
        });

        const shouldCompleteCourse =
          body.action === "MARK_COURSE_COMPLETED" ||
          attempt.assessment.scope === AssessmentScope.COURSE_FINAL;

        if (shouldCompleteCourse) {
          const enrollment = await tx.enrollment.update({
            where: { id: attempt.enrollmentId },
            data: {
              status: EnrollmentStatus.COMPLETED,
              completedAt: now,
              completionSource: EnrollmentCompletionSource.ADMIN_OVERRIDE,
              ...(attempt.assessment.scope === AssessmentScope.COURSE_FINAL
                ? {
                    courseFinalPassedAt: now,
                    courseFinalAttemptId: attempt.id,
                  }
                : {}),
            },
          });
          enrollmentUpdated = {
            id: enrollment.id,
            status: enrollment.status,
            completionSource: enrollment.completionSource,
            completedAt: enrollment.completedAt?.toISOString() ?? null,
          };
        }

        return updated;
      });
    }

    const after = {
      status: afterAttempt.status,
      score: afterAttempt.score,
      passed: afterAttempt.passed,
      enrollmentId: afterAttempt.enrollmentId,
      enrollmentUpdated,
    };

    await writeAuditLog({
      actorId,
      action: `ASSESSMENT_ATTEMPT_OVERRIDE_${body.action}`,
      entityType: "AssessmentAttempt",
      entityId: attemptId,
      severity: "WARNING",
      metadata: {
        reason,
        note: body.note ?? null,
        action: body.action,
        assessmentId: attempt.assessmentId,
        courseId: attempt.courseId,
      },
      beforeJson: before,
      afterJson: after,
      req,
    });

    await syncAutomaticQualificationSafe(attempt.courseId, [attempt.studentId]);

    if (enrollmentUpdated) {
      void ensureCertificateAfterCourseCompletion(attempt.enrollmentId, {
        actorId,
        req,
      });
    }

    return {
      attempt: mapAttemptAdminSummary({
        ...afterAttempt,
        student: null,
      }),
      action: body.action,
      reason,
      enrollmentUpdated,
    };
  });
}
