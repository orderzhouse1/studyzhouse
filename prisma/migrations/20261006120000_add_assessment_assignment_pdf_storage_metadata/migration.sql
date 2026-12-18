-- Additive only: provider-agnostic storage metadata for assessment assignment PDFs.
ALTER TABLE "Assessment" ADD COLUMN "assignmentPdfProvider" TEXT;
ALTER TABLE "Assessment" ADD COLUMN "assignmentPdfKey" TEXT;
ALTER TABLE "Assessment" ADD COLUMN "assignmentPdfUrl" TEXT;
ALTER TABLE "Assessment" ADD COLUMN "assignmentPdfMimeType" TEXT;
