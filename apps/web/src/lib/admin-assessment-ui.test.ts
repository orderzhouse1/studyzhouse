import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  ADMIN_ASSESSMENT_PDF_MISSING_WARNING,
  adminAssessmentPdfState,
  assessmentDeliveryModeLabelAr,
  defaultTrueFalseChoices,
  shouldShowAssessmentQuestionBuilder,
  markCorrectChoice,
  totalPointsForQuestions,
  validateMaxAttempts,
  validatePassingScore,
  validateQuestionDraft,
  validateTimeLimitMinutes,
} from "./admin-assessment-ui.js";

describe("admin assessment validation", () => {
  it("labels delivery modes and keeps admin UI PDF-only (hides MCQ builder)", () => {
    assert.equal(assessmentDeliveryModeLabelAr("QUIZ"), "أسئلة داخل المنصة");
    assert.equal(
      assessmentDeliveryModeLabelAr("PDF_ASSIGNMENT"),
      "ملف PDF + برومت تقييم",
    );
    assert.equal(shouldShowAssessmentQuestionBuilder("QUIZ"), false);
    assert.equal(shouldShowAssessmentQuestionBuilder("PDF_ASSIGNMENT"), false);
  });

  it("validates PDF enable requires an existing or pending file", async () => {
    const {
      canEnablePdfAssessment,
      validatePdfAssessmentEnable,
      adminPdfAssessmentDefaultDeliveryMode,
      isAdminAssessmentUiPdfOnly,
    } = await import("./admin-assessment-ui.js");
    assert.equal(isAdminAssessmentUiPdfOnly(), true);
    assert.equal(adminPdfAssessmentDefaultDeliveryMode(), "PDF_ASSIGNMENT");
    assert.equal(
      canEnablePdfAssessment({ hasExistingPdf: false, hasPendingFile: false }),
      false,
    );
    assert.equal(
      canEnablePdfAssessment({ hasExistingPdf: true, hasPendingFile: false }),
      true,
    );
    assert.equal(
      validatePdfAssessmentEnable({
        isEnabled: true,
        hasExistingPdf: false,
        hasPendingFile: false,
      }),
      "ارفع ملف PDF قبل تفعيل الاختبار.",
    );
    assert.equal(
      validatePdfAssessmentEnable({
        isEnabled: true,
        hasExistingPdf: false,
        hasPendingFile: true,
      }),
      null,
    );
  });

  it("rejects invalid passingScore", () => {
    assert.ok(validatePassingScore(-1));
    assert.ok(validatePassingScore(101));
    assert.equal(validatePassingScore(70), null);
    assert.equal(validatePassingScore(0), null);
    assert.equal(validatePassingScore(100), null);
  });

  it("rejects invalid maxAttempts", () => {
    assert.ok(validateMaxAttempts(0));
    assert.ok(validateMaxAttempts(-2));
    assert.equal(validateMaxAttempts(1), null);
    assert.equal(validateMaxAttempts(3), null);
  });

  it("rejects non-positive timeLimitMinutes when set", () => {
    assert.equal(validateTimeLimitMinutes(null), null);
    assert.ok(validateTimeLimitMinutes(0));
    assert.ok(validateTimeLimitMinutes(-5));
    assert.equal(validateTimeLimitMinutes(30), null);
  });

  it("requires exactly one correct choice for MULTIPLE_CHOICE_SINGLE", () => {
    const err = validateQuestionDraft({
      questionText: "ما هي العاصمة؟",
      questionType: "MULTIPLE_CHOICE_SINGLE",
      points: 1,
      choices: [
        { choiceText: "أ", isCorrect: true, sortOrder: 0 },
        { choiceText: "ب", isCorrect: true, sortOrder: 1 },
      ],
    });
    assert.equal(err, "يجب تحديد خيار صحيح واحد بالضبط.");
  });

  it("TRUE_FALSE requires exactly two choices and one correct", () => {
    assert.equal(
      validateQuestionDraft({
        questionText: "السماء زرقاء؟",
        questionType: "TRUE_FALSE",
        points: 1,
        choices: [
          { choiceText: "صح", isCorrect: true, sortOrder: 0 },
          { choiceText: "خطأ", isCorrect: false, sortOrder: 1 },
        ],
      }),
      null,
    );
    assert.equal(
      validateQuestionDraft({
        questionText: "هل هذا صحيح؟",
        questionType: "TRUE_FALSE",
        points: 1,
        choices: defaultTrueFalseChoices().concat([
          { choiceText: "ربما", isCorrect: false, sortOrder: 2 },
        ]),
      }),
      "سؤال صح/خطأ يتطلب خيارين بالضبط.",
    );
  });

  it("markCorrectChoice keeps a single correct answer", () => {
    const next = markCorrectChoice(
      [
        { choiceText: "أ", isCorrect: true, sortOrder: 0 },
        { choiceText: "ب", isCorrect: false, sortOrder: 1 },
      ],
      1,
    );
    assert.equal(next.filter((c) => c.isCorrect).length, 1);
    assert.equal(next[1]!.isCorrect, true);
  });

  it("preview total points counts active questions only", () => {
    assert.equal(
      totalPointsForQuestions([
        { isActive: true, points: 2 },
        { isActive: false, points: 5 },
        { isActive: true, points: 3 },
      ]),
      5,
    );
  });
});

describe("admin assessment schema-not-ready messaging", () => {
  it("maps ASSESSMENT_SCHEMA_NOT_READY to admin-safe banner text", async () => {
    const { AdminApiError } = await import("./courses-client-api.js");
    const {
      ASSESSMENT_SCHEMA_NOT_READY_ADMIN_MESSAGE,
      isAssessmentSchemaNotReadyError,
      adminMessageForAssessmentError,
    } = await import("./admin-assessment-api.js");

    const err = new AdminApiError(
      "نظام التقييمات غير جاهز على قاعدة البيانات بعد.",
      "ASSESSMENT_SCHEMA_NOT_READY",
    );
    assert.equal(isAssessmentSchemaNotReadyError(err), true);
    assert.equal(
      adminMessageForAssessmentError(err),
      ASSESSMENT_SCHEMA_NOT_READY_ADMIN_MESSAGE,
    );
    assert.match(ASSESSMENT_SCHEMA_NOT_READY_ADMIN_MESSAGE, /الهجرة/);
  });
});

describe("admin assessment API paths", () => {
  it("builds protected assessment PDF download path", async () => {
    const { adminAssessmentPdfDownloadPath } = await import(
      "./admin-assessment-api.js"
    );
    assert.equal(
      adminAssessmentPdfDownloadPath("assessment 1"),
      "/admin/assessments/assessment%201/assignment-pdf/download",
    );
  });

  it("documents expected admin endpoints used by Phase 5A", () => {
    const courseId = "cmpi2fjew008jr00yye5pqi3x";
    const lessonId = "lesson1";
    const assessmentId = "assess1";
    const questionId = "q1";
    const choiceId = "c1";

    assert.equal(
      `/admin/courses/${courseId}/final-assessment`,
      "/admin/courses/cmpi2fjew008jr00yye5pqi3x/final-assessment",
    );
    assert.equal(
      `/admin/lessons/${lessonId}/assessment`,
      "/admin/lessons/lesson1/assessment",
    );
    assert.equal(
      `/admin/assessments/${assessmentId}/questions`,
      "/admin/assessments/assess1/questions",
    );
    assert.equal(
      `/admin/assessment-questions/${questionId}`,
      "/admin/assessment-questions/q1",
    );
    assert.equal(
      `/admin/assessment-choices/${choiceId}`,
      "/admin/assessment-choices/c1",
    );
  });
});

describe("admin attempts UI helpers", () => {
  it("maps attempt status and passed labels in Arabic", async () => {
    const {
      adminAttemptStatusLabelAr,
      adminAttemptPassedLabelAr,
      adminAssessmentScopeLabelAr,
      adminOverrideActionLabelAr,
      adminOverrideWarningAr,
      validateAdminOverrideReason,
      buildAssessmentAttemptsQueryString,
      ADMIN_OVERRIDE_REASON_MIN_LENGTH,
    } = await import("./admin-assessment-ui.js");

    assert.equal(adminAttemptStatusLabelAr("IN_PROGRESS"), "قيد التنفيذ");
    assert.equal(adminAttemptStatusLabelAr("PASSED"), "ناجح");
    assert.equal(adminAttemptPassedLabelAr(true), "ناجح");
    assert.equal(adminAttemptPassedLabelAr(false), "راسب");
    assert.equal(adminAttemptPassedLabelAr(null), "غير محسوم");
    assert.equal(adminAssessmentScopeLabelAr("COURSE_FINAL"), "اختبار نهائي");
    assert.equal(adminAssessmentScopeLabelAr("LESSON_QUIZ"), "اختبار درس");

    assert.equal(
      adminOverrideActionLabelAr("MARK_PASSED"),
      "اعتبار المحاولة ناجحة",
    );
    assert.equal(
      adminOverrideActionLabelAr("MARK_COURSE_COMPLETED"),
      "إكمال الكورس يدويًا",
    );
    assert.match(adminOverrideWarningAr("MARK_PASSED"), /ناجحة/);
    assert.match(adminOverrideWarningAr("MARK_COURSE_COMPLETED"), /يدوي/);

    assert.ok(validateAdminOverrideReason("قصير"));
    assert.equal(
      validateAdminOverrideReason("أ".repeat(ADMIN_OVERRIDE_REASON_MIN_LENGTH)),
      null,
    );

    const qs = buildAssessmentAttemptsQueryString({
      status: "PASSED",
      passed: "true",
      page: 2,
      limit: 20,
      studentId: "clxxxxxxxxxxxxxxxxxxxxxxxx",
    });
    assert.match(qs, /status=PASSED/);
    assert.match(qs, /passed=true/);
    assert.match(qs, /page=2/);
    assert.match(qs, /limit=20/);
    assert.match(qs, /studentId=/);
  });

  it("maps NOT_IMPLEMENTED override to friendly Arabic message", async () => {
    const { AdminApiError } = await import("./courses-client-api.js");
    const {
      GRANT_EXTRA_ATTEMPT_NOT_IMPLEMENTED_MESSAGE,
      adminMessageForAssessmentError,
    } = await import("./admin-assessment-api.js");

    const err = new AdminApiError(
      "منح محاولة إضافية غير مدعوم في مخطط v1 الحالي.",
      "NOT_IMPLEMENTED",
    );
    assert.equal(
      adminMessageForAssessmentError(err),
      GRANT_EXTRA_ATTEMPT_NOT_IMPLEMENTED_MESSAGE,
    );
  });

  it("uses attempts-specific schema-not-ready banner copy", async () => {
    const { ASSESSMENT_SCHEMA_NOT_READY_ATTEMPTS_MESSAGE } = await import(
      "./admin-assessment-api.js"
    );
    assert.match(
      ASSESSMENT_SCHEMA_NOT_READY_ATTEMPTS_MESSAGE,
      /ستعمل هذه الصفحة بعد تطبيق هجرة/,
    );
  });
});

describe("protected PDF admin note still available", () => {
  it("keeps final assignment registry for mswdh-kwrs-18", async () => {
    const {
      getCourseFinalAssignmentBySlug,
      getCourseFinalAssignmentByCourseId,
      adminFinalAssignmentDownloadPath,
    } = await import("./course-final-assignments.js");

    const bySlug = getCourseFinalAssignmentBySlug("mswdh-kwrs-18");
    const byId = getCourseFinalAssignmentByCourseId(
      "cmpi2fjew008jr00yye5pqi3x",
    );
    assert.ok(bySlug);
    assert.ok(byId);
    assert.equal(bySlug!.courseId, byId!.courseId);
    const path = adminFinalAssignmentDownloadPath(byId!.courseId);
    assert.match(path, /\/admin\/courses\/.+\/final-assignment\/download$/);
    assert.equal(path.includes("/course-assets/"), false);
  });
});

describe("admin assessment PDF availability", () => {
  it("shows download only when the file is available", () => {
    assert.equal(
      adminAssessmentPdfState({
        hasAssignmentPdf: true,
        assignmentPdfStatus: "available",
        assignmentPdfOriginalName: "exam.pdf",
      }),
      "available",
    );
  });

  it("flags metadata without a resolvable file as missing (re-upload warning)", () => {
    assert.equal(
      adminAssessmentPdfState({
        hasAssignmentPdf: false,
        assignmentPdfStatus: "missing",
        assignmentPdfOriginalName: "exam.pdf",
      }),
      "missing",
    );
    assert.equal(
      adminAssessmentPdfState({
        hasAssignmentPdf: false,
        assignmentPdfOriginalName: "exam.pdf",
      }),
      "missing",
    );
    assert.match(ADMIN_ASSESSMENT_PDF_MISSING_WARNING, /إعادة رفع الملف/);
  });

  it("returns none when nothing was uploaded", () => {
    assert.equal(adminAssessmentPdfState(null), "none");
    assert.equal(
      adminAssessmentPdfState({
        hasAssignmentPdf: false,
        assignmentPdfOriginalName: null,
      }),
      "none",
    );
  });
});