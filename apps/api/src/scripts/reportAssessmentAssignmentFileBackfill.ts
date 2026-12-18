/**
 * Read-only by default. Reports legacy single-file rows that can be copied
 * into AssessmentAssignmentFile. Does not mark missing files as available.
 *
 * Usage:
 *   node apps/api/dist/scripts/reportAssessmentAssignmentFileBackfill.js
 *   node apps/api/dist/scripts/reportAssessmentAssignmentFileBackfill.js --apply
 *
 * Do not pass --apply on production until the report has been reviewed.
 */
import { AssessmentDeliveryMode } from "@prisma/client";

import {
  assignmentFileStatus,
  legacyAssignmentFileCreateData,
} from "../lib/assessmentAssignmentFiles.js";
import { describeAssessmentAssignmentPdf } from "../lib/assessmentAssignmentPdfStorage.js";
import { prisma } from "../lib/prisma.js";

async function main(): Promise<void> {
  const apply = process.argv.includes("--apply");
  const assessments = await prisma.assessment.findMany({
    where: { deliveryMode: AssessmentDeliveryMode.PDF_ASSIGNMENT },
    select: {
      id: true,
      scope: true,
      isEnabled: true,
      assignmentPdfPath: true,
      assignmentPdfOriginalName: true,
      assignmentPdfUploadedAt: true,
      assignmentPdfSize: true,
      assignmentPdfProvider: true,
      assignmentPdfKey: true,
      assignmentPdfUrl: true,
      assignmentPdfMimeType: true,
      _count: { select: { assignmentFiles: true } },
    },
    orderBy: { createdAt: "asc" },
  });

  let candidates = 0;
  let copied = 0;
  for (const assessment of assessments) {
    if (assessment._count.assignmentFiles > 0) continue;
    const legacyStatus = describeAssessmentAssignmentPdf(assessment);
    if (legacyStatus === "none") continue;
    const data = legacyAssignmentFileCreateData(assessment);
    if (!data) continue;
    candidates += 1;
    const status = assignmentFileStatus(data);
    console.log(
      [
        assessment.id,
        assessment.scope,
        assessment.isEnabled ? "enabled" : "disabled",
        legacyStatus,
        status,
        data.originalFileName,
      ].join(" | "),
    );
    if (!apply) continue;
    await prisma.assessmentAssignmentFile.create({
      data: { ...data, uploadedById: null },
    });
    copied += 1;
  }

  console.log(
    `candidates=${candidates} copied=${copied} mode=${apply ? "apply" : "report"}`,
  );
  if (!apply) {
    console.log("No rows were written. Re-run with --apply after review.");
  }
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
