import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  assessmentAttemptHref,
  copyableAssessmentPrompt,
  assessmentPrimaryActionLabelAr,
  assessmentStatusMessageAr,
  mapAssessmentBlockersToArabic,
  pdfAssignmentFileActions,
  resolveAssessmentPrimaryAction,
  resultHasAnswerReview,
  shouldDisambiguateFinalAssignmentTitle,
  shouldShowCourseFinalCard,
  shouldShowLessonQuizCard,
  shouldShowPdfAssignmentCard,
} from "./student-assessment-ui.js";

function baseItem(
  overrides: Partial<Parameters<typeof resolveAssessmentPrimaryAction>[0]> = {},
) {
  return {
    uiStatus: "available" as const,
    isLocked: false,
    attemptsRemaining: 2,
    inProgressAttemptId: null,
    ...overrides,
  };
}

describe("student assessment UI helpers", () => {
  it("shows PDF cards only for enabled PDF assignments", () => {
    const item = {
      lessonId: "l1",
      assessmentId: "a1",
      scope: "LESSON_QUIZ" as const,
      deliveryMode: "PDF_ASSIGNMENT" as const,
      title: "Assignment",
      isEnabled: true,
      isLocked: false,
      lockReason: null,
      attemptsUsed: 0,
      attemptsRemaining: 0,
      bestScore: null,
      passed: false,
      latestAttemptStatus: null,
      uiStatus: "available" as const,
    };
    assert.equal(shouldShowPdfAssignmentCard(item), true);
    assert.equal(
      shouldShowPdfAssignmentCard({ ...item, deliveryMode: "QUIZ" }),
      false,
    );
  });

  it("normalizes the student prompt before copying", () => {
    assert.equal(copyableAssessmentPrompt("  قيّم عملي  "), "قيّم عملي");
    assert.equal(copyableAssessmentPrompt("   "), null);
    assert.equal(copyableAssessmentPrompt(null), null);
  });

  it("maps lesson quiz status messages in Arabic", () => {
    assert.equal(
      assessmentStatusMessageAr("lesson_quiz", "locked"),
      "هذا الاختبار غير متاح بعد.",
    );
    assert.equal(
      assessmentStatusMessageAr("lesson_quiz", "available"),
      "اختبار الدرس متاح الآن.",
    );
    assert.equal(
      assessmentStatusMessageAr("lesson_quiz", "passed"),
      "تم اجتياز اختبار الدرس.",
    );
  });

  it("maps course final status messages in Arabic", () => {
    assert.equal(
      assessmentStatusMessageAr("course_final", "locked"),
      "أكمل الدروس المطلوبة واختبارات الدروس المطلوبة أولاً لفتح الاختبار النهائي.",
    );
    assert.equal(
      assessmentStatusMessageAr("course_final", "available"),
      "الاختبار النهائي متاح الآن.",
    );
    assert.equal(
      assessmentStatusMessageAr("course_final", "passed"),
      "تم اجتياز الاختبار النهائي.",
    );
  });

  it("resolves primary actions for available / in_progress / passed", () => {
    assert.equal(resolveAssessmentPrimaryAction(baseItem()), "start");
    assert.equal(
      resolveAssessmentPrimaryAction(
        baseItem({ uiStatus: "in_progress", inProgressAttemptId: "att1" }),
      ),
      "continue",
    );
    assert.equal(
      resolveAssessmentPrimaryAction(baseItem({ uiStatus: "passed" })),
      "view_result",
    );
    assert.equal(
      resolveAssessmentPrimaryAction(
        baseItem({ uiStatus: "locked", isLocked: true }),
      ),
      "disabled",
    );
  });

  it("labels start buttons correctly", () => {
    assert.equal(
      assessmentPrimaryActionLabelAr("lesson_quiz", "start"),
      "بدء الاختبار",
    );
    assert.equal(
      assessmentPrimaryActionLabelAr("course_final", "start"),
      "بدء الاختبار النهائي",
    );
  });

  it("shows lesson/final cards only when enabled and configured", () => {
    assert.equal(
      shouldShowLessonQuizCard({
        lessonId: "l1",
        assessmentId: "a1",
        scope: "LESSON_QUIZ",
        title: "Quiz",
        isEnabled: true,
        isLocked: false,
        lockReason: null,
        attemptsUsed: 0,
        attemptsRemaining: 2,
        bestScore: null,
        passed: false,
        latestAttemptStatus: null,
        uiStatus: "available",
      }),
      true,
    );
    assert.equal(
      shouldShowLessonQuizCard({
        lessonId: "l1",
        assessmentId: "a1",
        scope: "LESSON_QUIZ",
        title: "Quiz",
        isEnabled: false,
        isLocked: false,
        lockReason: null,
        attemptsUsed: 0,
        attemptsRemaining: 0,
        bestScore: null,
        passed: false,
        latestAttemptStatus: null,
        uiStatus: "disabled",
      }),
      false,
    );
    assert.equal(shouldShowCourseFinalCard(null), false);
    assert.equal(
      shouldShowCourseFinalCard({
        lessonId: null,
        assessmentId: "a-final",
        scope: "COURSE_FINAL",
        deliveryMode: "PDF_ASSIGNMENT",
        title: "Final",
        isEnabled: true,
        isLocked: true,
        lockReason: "أكمل الدروس",
        attemptsUsed: 0,
        attemptsRemaining: 0,
        bestScore: null,
        passed: false,
        latestAttemptStatus: null,
        uiStatus: "locked",
      }),
      false,
    );
    assert.equal(
      shouldShowPdfAssignmentCard({
        lessonId: null,
        assessmentId: "a-final",
        scope: "COURSE_FINAL",
        deliveryMode: "PDF_ASSIGNMENT",
        title: "Final",
        isEnabled: true,
        isLocked: true,
        lockReason: "أكمل الدروس",
        attemptsUsed: 0,
        attemptsRemaining: 0,
        bestScore: null,
        passed: false,
        latestAttemptStatus: null,
        uiStatus: "locked",
      }),
      false,
    );
    assert.equal(
      shouldShowCourseFinalCard({
        lessonId: null,
        assessmentId: "a-final",
        scope: "COURSE_FINAL",
        deliveryMode: "PDF_ASSIGNMENT",
        title: "Final",
        isEnabled: true,
        isLocked: false,
        lockReason: null,
        attemptsUsed: 0,
        attemptsRemaining: 0,
        bestScore: null,
        passed: false,
        latestAttemptStatus: null,
        uiStatus: "available",
      }),
      true,
    );
  });

  it("disambiguates PDF title only when both cards exist", () => {
    assert.equal(shouldDisambiguateFinalAssignmentTitle(true, true), true);
    assert.equal(shouldDisambiguateFinalAssignmentTitle(true, false), false);
    assert.equal(shouldDisambiguateFinalAssignmentTitle(false, true), false);
  });

  it("builds attempt placeholder href", () => {
    assert.equal(
      assessmentAttemptHref("mswdh-kwrs-18", "att123"),
      "/learn/mswdh-kwrs-18/assessments/att123",
    );
  });

  it("maps blockers to Arabic without inventing answers", () => {
    assert.deepEqual(
      mapAssessmentBlockersToArabic(["REQUIRED_LESSONS_INCOMPLETE"]),
      ["أكمل الدروس المطلوبة أولاً."],
    );
  });

  it("result review gate does not invent correct answers", () => {
    assert.equal(resultHasAnswerReview(null), false);
    assert.equal(resultHasAnswerReview({ questions: [] }), false);
    assert.equal(resultHasAnswerReview({ questions: [{ id: "q1" }] }), true);
  });
});

describe("attempt answer state helpers", () => {
  it("initializes answers map from saved selections", async () => {
    const {
      initAttemptAnswersMap,
      selectSingleChoiceAnswer,
      countAnsweredQuestions,
      answersMapToSubmitPayload,
      formatRemainingSeconds,
      publicQuestionLeaksCorrectness,
      assessmentScopeLabelAr,
    } = await import("./student-assessment-ui.js");

    const questions = [{ id: "q1" }, { id: "q2" }];
    const map = initAttemptAnswersMap(questions, [
      { questionId: "q1", selectedChoiceIds: ["c1", "c2"] },
    ]);
    assert.deepEqual(map.q1, ["c1"]);
    assert.deepEqual(map.q2, []);

    const next = selectSingleChoiceAnswer(map, "q2", "c9");
    assert.deepEqual(next.q2, ["c9"]);
    assert.equal(countAnsweredQuestions(next, ["q1", "q2"]), 2);

    assert.deepEqual(answersMapToSubmitPayload(next, ["q1", "q2"]), [
      { questionId: "q1", selectedChoiceIds: ["c1"] },
      { questionId: "q2", selectedChoiceIds: ["c9"] },
    ]);

    assert.equal(formatRemainingSeconds(65), "01:05");
    assert.equal(formatRemainingSeconds(3661), "01:01:01");
    assert.equal(assessmentScopeLabelAr("COURSE_FINAL"), "الاختبار النهائي");
    assert.equal(assessmentScopeLabelAr("LESSON_QUIZ"), "اختبار الدرس");

    assert.equal(
      publicQuestionLeaksCorrectness({
        id: "q1",
        questionText: "؟",
        choices: [{ id: "c1", choiceText: "أ", sortOrder: 0 }],
      }),
      false,
    );
    assert.equal(
      publicQuestionLeaksCorrectness({
        id: "q1",
        choices: [{ id: "c1", isCorrect: true }],
      }),
      true,
    );
  });
});

describe("student assessment API error helpers", () => {
  it("maps ASSESSMENT_SCHEMA_NOT_READY to student-safe message", async () => {
    const { StudentApiError } = await import("./student-client-api.js");
    const {
      ASSESSMENT_UNAVAILABLE_STUDENT_MESSAGE,
      isAssessmentSchemaNotReadyError,
      studentMessageForAssessmentError,
    } = await import("./student-assessment-api.js");

    const err = new StudentApiError(
      "نظام التقييمات غير جاهز على قاعدة البيانات بعد. لم تُطبَّق الهجرة.",
      "ASSESSMENT_SCHEMA_NOT_READY",
    );
    assert.equal(isAssessmentSchemaNotReadyError(err), true);
    assert.equal(
      studentMessageForAssessmentError(err),
      ASSESSMENT_UNAVAILABLE_STUDENT_MESSAGE,
    );
    assert.equal(
      studentMessageForAssessmentError(err).includes("P2021"),
      false,
    );
    assert.equal(
      studentMessageForAssessmentError(err).includes("schema"),
      false,
    );
  });
});

describe("protected final assignment download paths", () => {
  it("assessment PDF path uses the protected student endpoint", async () => {
    const { studentAssessmentPdfDownloadPath } = await import(
      "./student-assessment-api.js"
    );
    assert.equal(
      studentAssessmentPdfDownloadPath("assessment 1"),
      "/student/assessments/assessment%201/assignment-pdf/download",
    );
  });

  it("student download path is protected API, not public /course-assets", async () => {
    const { studentFinalAssignmentDownloadPath, getCourseFinalAssignmentBySlug } =
      await import("./course-final-assignments.js");

    const meta = getCourseFinalAssignmentBySlug("mswdh-kwrs-18");
    assert.ok(meta);
    const path = studentFinalAssignmentDownloadPath(meta!.courseSlug);
    assert.match(path, /\/student\/courses\/.+\/final-assignment\/download$/);
    assert.equal(path.includes("/course-assets/"), false);
    assert.equal(path.startsWith("http"), false);
  });
});

describe("PDF assignment file actions", () => {
  it("shows the download button when the file exists", () => {
    const actions = pdfAssignmentFileActions({
      hasAssignmentPdf: true,
      downloadFailedAsMissing: false,
      hasSubmission: false,
    });
    assert.equal(actions.showDownload, true);
    assert.equal(actions.showUnavailableMessage, false);
    assert.equal(actions.submitDisabledForMissingFile, false);
  });

  it("hides download and blocks first submission when the file is missing", () => {
    const actions = pdfAssignmentFileActions({
      hasAssignmentPdf: false,
      downloadFailedAsMissing: false,
      hasSubmission: false,
    });
    assert.equal(actions.showDownload, false);
    assert.equal(actions.showUnavailableMessage, true);
    assert.equal(actions.submitDisabledForMissingFile, true);
  });

  it("switches to unavailable after a missing-file download error, never both", () => {
    const actions = pdfAssignmentFileActions({
      hasAssignmentPdf: true,
      downloadFailedAsMissing: true,
      hasSubmission: true,
    });
    assert.equal(actions.showDownload, false);
    assert.equal(actions.showUnavailableMessage, true);
    assert.equal(actions.submitDisabledForMissingFile, false);
  });
});