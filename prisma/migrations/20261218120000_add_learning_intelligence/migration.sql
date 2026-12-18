-- CreateEnum
CREATE TYPE "LearningEventSource" AS ENUM ('BROWSER', 'SERVER', 'ADMIN');

-- CreateEnum
CREATE TYPE "PracticalAssignmentStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "PracticalResourceKind" AS ENUM ('STUDENT_TASK', 'MODEL_ANSWER');

-- CreateEnum
CREATE TYPE "PracticalSubmissionStatus" AS ENUM ('UPLOADED', 'QUEUED', 'EVALUATING', 'PASSED', 'REVISION_REQUIRED', 'PROCESSING_FAILED', 'MANUAL_REVIEW_REQUIRED');

-- CreateEnum
CREATE TYPE "EvaluationJobStatus" AS ENUM ('QUEUED', 'RUNNING', 'SUCCEEDED', 'FAILED');

-- CreateTable
CREATE TABLE "PlaybackSession" (
    "id" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "courseId" TEXT NOT NULL,
    "lessonId" TEXT NOT NULL,
    "enrollmentId" TEXT NOT NULL,
    "clientSessionId" TEXT NOT NULL,
    "videoId" TEXT NOT NULL,
    "durationSeconds" INTEGER NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastEventAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeq" INTEGER NOT NULL DEFAULT -1,
    "lastPosition" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "endedObserved" BOOLEAN NOT NULL DEFAULT false,
    "userAgentClass" TEXT,

    CONSTRAINT "PlaybackSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlaybackSegment" (
    "id" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "lessonId" TEXT NOT NULL,
    "clientSegmentId" TEXT NOT NULL,
    "startSeconds" DOUBLE PRECISION NOT NULL,
    "endSeconds" DOUBLE PRECISION NOT NULL,
    "playbackRate" DOUBLE PRECISION NOT NULL DEFAULT 1,
    "wallClockSeconds" DOUBLE PRECISION NOT NULL,
    "hidden" BOOLEAN NOT NULL DEFAULT false,
    "suspicious" BOOLEAN NOT NULL DEFAULT false,
    "suspiciousReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PlaybackSegment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LearningEvent" (
    "id" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "courseId" TEXT,
    "lessonId" TEXT,
    "sessionId" TEXT,
    "type" TEXT NOT NULL,
    "source" "LearningEventSource" NOT NULL DEFAULT 'BROWSER',
    "clientEventId" TEXT,
    "seq" INTEGER,
    "positionSeconds" DOUBLE PRECISION,
    "prevPosition" DOUBLE PRECISION,
    "playbackRate" DOUBLE PRECISION,
    "visibility" TEXT,
    "clientTs" TIMESTAMP(3),
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "metadata" JSONB,
    "actorId" TEXT,

    CONSTRAINT "LearningEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LessonPlaybackSummary" (
    "id" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "courseId" TEXT NOT NULL,
    "lessonId" TEXT NOT NULL,
    "durationSeconds" INTEGER NOT NULL,
    "uniqueCoveredSeconds" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "coveragePercent" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "observedPlaybackSeconds" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "activePlaybackSeconds" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "replaySeconds" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "hiddenPlaybackSeconds" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "sessionsCount" INTEGER NOT NULL DEFAULT 0,
    "seeksForward" INTEGER NOT NULL DEFAULT 0,
    "seeksBackward" INTEGER NOT NULL DEFAULT 0,
    "maxPlaybackRate" DOUBLE PRECISION NOT NULL DEFAULT 1,
    "suspiciousSegments" INTEGER NOT NULL DEFAULT 0,
    "coveredJson" JSONB,
    "firstActivityAt" TIMESTAMP(3),
    "lastActivityAt" TIMESTAMP(3),
    "dirty" BOOLEAN NOT NULL DEFAULT true,
    "computedAt" TIMESTAMP(3),

    CONSTRAINT "LessonPlaybackSummary_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PracticalAssignment" (
    "id" TEXT NOT NULL,
    "courseId" TEXT NOT NULL,
    "lessonId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "instructions" TEXT NOT NULL,
    "status" "PracticalAssignmentStatus" NOT NULL DEFAULT 'DRAFT',
    "isRequired" BOOLEAN NOT NULL DEFAULT true,
    "aiEnabled" BOOLEAN NOT NULL DEFAULT true,
    "passThreshold" INTEGER NOT NULL DEFAULT 80,
    "allowedFormats" TEXT[] DEFAULT ARRAY['pdf', 'docx', 'txt']::TEXT[],
    "maxFileBytes" INTEGER NOT NULL DEFAULT 10485760,
    "maxAttempts" INTEGER,
    "allowTextResponse" BOOLEAN NOT NULL DEFAULT false,
    "qualificationRelevant" BOOLEAN NOT NULL DEFAULT true,
    "modelAnswerText" TEXT,
    "evaluatorNotes" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "publishedVersionId" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PracticalAssignment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PracticalRubricCriterion" (
    "id" TEXT NOT NULL,
    "assignmentId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "satisfactory" TEXT NOT NULL DEFAULT '',
    "maxPoints" INTEGER NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "PracticalRubricCriterion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PracticalAssignmentResource" (
    "id" TEXT NOT NULL,
    "assignmentId" TEXT NOT NULL,
    "kind" "PracticalResourceKind" NOT NULL,
    "provider" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "originalFileName" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "extractedText" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "uploadedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PracticalAssignmentResource_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PracticalAssignmentVersion" (
    "id" TEXT NOT NULL,
    "assignmentId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "instructions" TEXT NOT NULL,
    "modelAnswerText" TEXT NOT NULL,
    "evaluatorNotes" TEXT,
    "rubricJson" JSONB NOT NULL,
    "passThreshold" INTEGER NOT NULL,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PracticalAssignmentVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PracticalSubmission" (
    "id" TEXT NOT NULL,
    "assignmentId" TEXT NOT NULL,
    "versionId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "courseId" TEXT NOT NULL,
    "attemptNo" INTEGER NOT NULL,
    "status" "PracticalSubmissionStatus" NOT NULL DEFAULT 'UPLOADED',
    "provider" TEXT,
    "key" TEXT,
    "originalFileName" TEXT,
    "mimeType" TEXT,
    "size" INTEGER,
    "textResponse" TEXT,
    "extractedText" TEXT,
    "contentHash" TEXT NOT NULL,
    "finalScore" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PracticalSubmission_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EvaluationJob" (
    "id" TEXT NOT NULL,
    "submissionId" TEXT NOT NULL,
    "status" "EvaluationJobStatus" NOT NULL DEFAULT 'QUEUED',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "maxAttempts" INTEGER NOT NULL DEFAULT 4,
    "runAfter" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lockedAt" TIMESTAMP(3),
    "lockedBy" TEXT,
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EvaluationJob_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PracticalEvaluation" (
    "id" TEXT NOT NULL,
    "submissionId" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "evaluatorVersion" TEXT NOT NULL,
    "isMock" BOOLEAN NOT NULL DEFAULT false,
    "totalScore" INTEGER NOT NULL,
    "passed" BOOLEAN NOT NULL,
    "needsManualReview" BOOLEAN NOT NULL DEFAULT false,
    "resultJson" JSONB NOT NULL,
    "inputTokens" INTEGER,
    "outputTokens" INTEGER,
    "costMicroUsd" INTEGER,
    "durationMs" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PracticalEvaluation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PracticalReview" (
    "id" TEXT NOT NULL,
    "submissionId" TEXT NOT NULL,
    "reviewerId" TEXT NOT NULL,
    "previousScore" INTEGER,
    "newScore" INTEGER NOT NULL,
    "newStatus" "PracticalSubmissionStatus" NOT NULL,
    "reason" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PracticalReview_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CourseQualificationPolicy" (
    "id" TEXT NOT NULL,
    "courseId" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "requireAllRequiredTasks" BOOLEAN NOT NULL DEFAULT true,
    "requireLessonQuizzesPassed" BOOLEAN NOT NULL DEFAULT false,
    "requireFinalAssessment" BOOLEAN NOT NULL DEFAULT false,
    "minAverageScore" INTEGER,
    "notes" TEXT,
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CourseQualificationPolicy_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "QualificationDecision" (
    "id" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "courseId" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "evidence" JSONB,
    "reviewerId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "QualificationDecision_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PlaybackSession_studentId_lessonId_idx" ON "PlaybackSession"("studentId", "lessonId");

-- CreateIndex
CREATE INDEX "PlaybackSession_courseId_lastEventAt_idx" ON "PlaybackSession"("courseId", "lastEventAt");

-- CreateIndex
CREATE UNIQUE INDEX "PlaybackSession_studentId_clientSessionId_key" ON "PlaybackSession"("studentId", "clientSessionId");

-- CreateIndex
CREATE INDEX "PlaybackSegment_studentId_lessonId_idx" ON "PlaybackSegment"("studentId", "lessonId");

-- CreateIndex
CREATE UNIQUE INDEX "PlaybackSegment_sessionId_clientSegmentId_key" ON "PlaybackSegment"("sessionId", "clientSegmentId");

-- CreateIndex
CREATE INDEX "LearningEvent_studentId_receivedAt_idx" ON "LearningEvent"("studentId", "receivedAt");

-- CreateIndex
CREATE INDEX "LearningEvent_studentId_courseId_receivedAt_idx" ON "LearningEvent"("studentId", "courseId", "receivedAt");

-- CreateIndex
CREATE INDEX "LearningEvent_receivedAt_idx" ON "LearningEvent"("receivedAt");

-- CreateIndex
CREATE UNIQUE INDEX "LearningEvent_studentId_clientEventId_key" ON "LearningEvent"("studentId", "clientEventId");

-- CreateIndex
CREATE INDEX "LessonPlaybackSummary_studentId_courseId_idx" ON "LessonPlaybackSummary"("studentId", "courseId");

-- CreateIndex
CREATE INDEX "LessonPlaybackSummary_dirty_idx" ON "LessonPlaybackSummary"("dirty");

-- CreateIndex
CREATE UNIQUE INDEX "LessonPlaybackSummary_studentId_lessonId_key" ON "LessonPlaybackSummary"("studentId", "lessonId");

-- CreateIndex
CREATE INDEX "PracticalAssignment_courseId_status_idx" ON "PracticalAssignment"("courseId", "status");

-- CreateIndex
CREATE INDEX "PracticalAssignment_lessonId_status_idx" ON "PracticalAssignment"("lessonId", "status");

-- CreateIndex
CREATE INDEX "PracticalRubricCriterion_assignmentId_sortOrder_idx" ON "PracticalRubricCriterion"("assignmentId", "sortOrder");

-- CreateIndex
CREATE UNIQUE INDEX "PracticalRubricCriterion_assignmentId_key_key" ON "PracticalRubricCriterion"("assignmentId", "key");

-- CreateIndex
CREATE INDEX "PracticalAssignmentResource_assignmentId_kind_isActive_idx" ON "PracticalAssignmentResource"("assignmentId", "kind", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "PracticalAssignmentVersion_assignmentId_version_key" ON "PracticalAssignmentVersion"("assignmentId", "version");

-- CreateIndex
CREATE INDEX "PracticalSubmission_studentId_courseId_idx" ON "PracticalSubmission"("studentId", "courseId");

-- CreateIndex
CREATE INDEX "PracticalSubmission_assignmentId_status_idx" ON "PracticalSubmission"("assignmentId", "status");

-- CreateIndex
CREATE INDEX "PracticalSubmission_assignmentId_studentId_contentHash_idx" ON "PracticalSubmission"("assignmentId", "studentId", "contentHash");

-- CreateIndex
CREATE UNIQUE INDEX "PracticalSubmission_assignmentId_studentId_attemptNo_key" ON "PracticalSubmission"("assignmentId", "studentId", "attemptNo");

-- CreateIndex
CREATE UNIQUE INDEX "EvaluationJob_submissionId_key" ON "EvaluationJob"("submissionId");

-- CreateIndex
CREATE INDEX "EvaluationJob_status_runAfter_idx" ON "EvaluationJob"("status", "runAfter");

-- CreateIndex
CREATE INDEX "PracticalEvaluation_submissionId_createdAt_idx" ON "PracticalEvaluation"("submissionId", "createdAt");

-- CreateIndex
CREATE INDEX "PracticalEvaluation_createdAt_idx" ON "PracticalEvaluation"("createdAt");

-- CreateIndex
CREATE INDEX "PracticalReview_submissionId_idx" ON "PracticalReview"("submissionId");

-- CreateIndex
CREATE UNIQUE INDEX "CourseQualificationPolicy_courseId_key" ON "CourseQualificationPolicy"("courseId");

-- CreateIndex
CREATE INDEX "QualificationDecision_studentId_courseId_createdAt_idx" ON "QualificationDecision"("studentId", "courseId", "createdAt");

-- AddForeignKey
ALTER TABLE "PlaybackSession" ADD CONSTRAINT "PlaybackSession_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlaybackSession" ADD CONSTRAINT "PlaybackSession_lessonId_fkey" FOREIGN KEY ("lessonId") REFERENCES "Lesson"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlaybackSession" ADD CONSTRAINT "PlaybackSession_enrollmentId_fkey" FOREIGN KEY ("enrollmentId") REFERENCES "Enrollment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlaybackSegment" ADD CONSTRAINT "PlaybackSegment_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "PlaybackSession"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LearningEvent" ADD CONSTRAINT "LearningEvent_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PracticalAssignment" ADD CONSTRAINT "PracticalAssignment_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "Course"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PracticalAssignment" ADD CONSTRAINT "PracticalAssignment_lessonId_fkey" FOREIGN KEY ("lessonId") REFERENCES "Lesson"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PracticalRubricCriterion" ADD CONSTRAINT "PracticalRubricCriterion_assignmentId_fkey" FOREIGN KEY ("assignmentId") REFERENCES "PracticalAssignment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PracticalAssignmentResource" ADD CONSTRAINT "PracticalAssignmentResource_assignmentId_fkey" FOREIGN KEY ("assignmentId") REFERENCES "PracticalAssignment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PracticalAssignmentVersion" ADD CONSTRAINT "PracticalAssignmentVersion_assignmentId_fkey" FOREIGN KEY ("assignmentId") REFERENCES "PracticalAssignment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PracticalSubmission" ADD CONSTRAINT "PracticalSubmission_assignmentId_fkey" FOREIGN KEY ("assignmentId") REFERENCES "PracticalAssignment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PracticalSubmission" ADD CONSTRAINT "PracticalSubmission_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "PracticalAssignmentVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PracticalSubmission" ADD CONSTRAINT "PracticalSubmission_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EvaluationJob" ADD CONSTRAINT "EvaluationJob_submissionId_fkey" FOREIGN KEY ("submissionId") REFERENCES "PracticalSubmission"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PracticalEvaluation" ADD CONSTRAINT "PracticalEvaluation_submissionId_fkey" FOREIGN KEY ("submissionId") REFERENCES "PracticalSubmission"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PracticalReview" ADD CONSTRAINT "PracticalReview_submissionId_fkey" FOREIGN KEY ("submissionId") REFERENCES "PracticalSubmission"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CourseQualificationPolicy" ADD CONSTRAINT "CourseQualificationPolicy_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "Course"("id") ON DELETE CASCADE ON UPDATE CASCADE;

