-- Additive only: many assignment files per assessment.
-- Existing Assessment assignmentPdf* columns are left in place.
CREATE TABLE "AssessmentAssignmentFile" (
    "id" TEXT NOT NULL,
    "assessmentId" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "url" TEXT,
    "originalFileName" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "label" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "uploadedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AssessmentAssignmentFile_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "AssessmentAssignmentFile_assessmentId_isActive_sortOrder_idx" ON "AssessmentAssignmentFile"("assessmentId", "isActive", "sortOrder");

CREATE INDEX "AssessmentAssignmentFile_uploadedById_idx" ON "AssessmentAssignmentFile"("uploadedById");

ALTER TABLE "AssessmentAssignmentFile" ADD CONSTRAINT "AssessmentAssignmentFile_assessmentId_fkey" FOREIGN KEY ("assessmentId") REFERENCES "Assessment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "AssessmentAssignmentFile" ADD CONSTRAINT "AssessmentAssignmentFile_uploadedById_fkey" FOREIGN KEY ("uploadedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
