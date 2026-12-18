/**
 * Read-only report of assessment assignment PDF availability.
 * Never writes to the database or storage.
 *
 * Usage (inside the API container): node apps/api/dist/scripts/reportAssessmentAssignmentPdfs.js
 */
import { AssessmentDeliveryMode } from "@prisma/client";

import { describeAssessmentAssignmentPdf } from "../lib/assessmentAssignmentPdfStorage.js";
import { prisma } from "../lib/prisma.js";

async function main(): Promise<void> {
  const rows = await prisma.assessment.findMany({
    where: { deliveryMode: AssessmentDeliveryMode.PDF_ASSIGNMENT },
    select: {
      id: true,
      courseId: true,
      lessonId: true,
      scope: true,
      isEnabled: true,
      assignmentPdfPath: true,
      assignmentPdfOriginalName: true,
      assignmentPdfProvider: true,
      assignmentPdfKey: true,
      assignmentPdfUrl: true,
      assignmentPdfMimeType: true,
      course: { select: { title: true } },
      lesson: { select: { title: true } },
    },
    orderBy: [{ courseId: "asc" }, { scope: "asc" }],
  });

  const counts = { none: 0, available: 0, missing: 0 };
  const missing: string[] = [];
  for (const row of rows) {
    const status = describeAssessmentAssignmentPdf(row);
    counts[status] += 1;
    if (status === "missing") {
      missing.push(
        [
          row.id,
          row.scope,
          row.isEnabled ? "enabled" : "disabled",
          row.assignmentPdfProvider ?? "legacy-local",
          row.course.title,
          row.lesson?.title ?? "-",
          row.assignmentPdfOriginalName ?? "-",
        ].join(" | "),
      );
    }
  }

  console.log(`PDF_ASSIGNMENT assessments: ${rows.length}`);
  console.log(
    `available=${counts.available} missing=${counts.missing} none=${counts.none}`,
  );
  if (missing.length) {
    console.log("\nNeeds re-upload (id | scope | state | provider | course | lesson | file):");
    for (const line of missing) console.log(line);
  }
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
