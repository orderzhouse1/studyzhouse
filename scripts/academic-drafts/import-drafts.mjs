/**
 * Imports the content-writing DRAFT practical assignments as status DRAFT (never published).
 * Run inside studyzhouse-api with both files copied next to it:
 *   node import-drafts.mjs            -> dry run (prints the plan)
 *   node import-drafts.mjs --apply    -> creates missing drafts (idempotent by lesson + title)
 * Drafts are invisible to students; publishing is blocked while the DRAFT marker remains.
 */
import { PrismaClient } from "@prisma/client";
import { DRAFTS, MARKER, NOT_PROPOSED } from "./content-writing-drafts.mjs";

const apply = process.argv.includes("--apply");
const p = new PrismaClient();
const plan = [];
for (const d of DRAFTS) {
  const total = d.rubric.reduce((a, c) => a + c.maxPoints, 0);
  if (total !== 100) throw new Error(`${d.id}: rubric totals ${total}`);
  for (const t of d.targets) {
    const course = await p.course.findUnique({ where: { slug: t.slug }, select: { id: true } });
    const lessons = course
      ? await p.lesson.findMany({ where: { courseId: course.id, status: "PUBLISHED" }, select: { id: true, title: true } })
      : [];
    const lesson = lessons.find((l) => l.title.trim() === t.lesson) ?? lessons.find((l) => l.title.includes(t.lesson));
    const row = { draft: d.id, slug: t.slug, lessonMatch: t.lesson, lessonId: lesson?.id ?? null, action: "skip" };
    if (!course || !lesson) {
      row.action = "missing-lesson";
    } else if (await p.practicalAssignment.findFirst({ where: { lessonId: lesson.id, title: d.title } })) {
      row.action = "exists";
    } else {
      row.action = apply ? "created" : "would-create";
      if (apply) {
        const notes = [
          MARKER,
          d.evaluatorNotes,
          `الأخطاء الشائعة:\n- ${d.commonMistakes.join("\n- ")}`,
          `المهارة المستهدفة: ${d.skill}`,
          `الصلة بالتأهيل: ${d.qualification}`,
          "قاعدة النجاح: الدرجة أعلى من 80 من 100؛ 80 فما دون تتطلب تعديلًا.",
        ].join("\n\n");
        const a = await p.practicalAssignment.create({
          data: {
            courseId: course.id,
            lessonId: lesson.id,
            title: d.title,
            instructions: `${d.instructions}\n\nالمطلوب تسليمه: ${d.deliverables}\n\nقاعدة النجاح: تُقبل المهمة بدرجة أعلى من 80 من 100، وما دون ذلك يتطلب تعديلًا وإعادة تسليم.`,
            status: "DRAFT",
            isRequired: true,
            aiEnabled: true,
            passThreshold: 80,
            qualificationRelevant: true,
            modelAnswerText: `${MARKER}\n\n${d.modelAnswer}`,
            evaluatorNotes: notes,
            criteria: { create: d.rubric.map((c, i) => ({ ...c, sortOrder: i })) },
          },
          select: { id: true },
        });
        await p.auditLog.create({
          data: {
            action: "PRACTICAL_ASSIGNMENT_DRAFT_IMPORTED",
            entityType: "PracticalAssignment",
            entityId: a.id,
            metadataJson: { draftId: d.id, courseSlug: t.slug, status: "DRAFT", note: MARKER },
          },
        });
        row.assignmentId = a.id;
      }
    }
    plan.push(row);
  }
}
console.log(JSON.stringify({ apply, rows: plan, notProposed: NOT_PROPOSED.map((n) => n.slug) }, null, 1));
await p.$disconnect();
