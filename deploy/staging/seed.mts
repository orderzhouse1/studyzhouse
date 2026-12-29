/**
 * Synthetic staging data: accounts, and a tiny professional course that is NOT the real curriculum.
 * Run inside the staging API container only. Safe to repeat: passwords are replaced, the course is kept.
 */
import { randomBytes } from "node:crypto";

import argon2 from "argon2";

import { prisma } from "../../apps/api/src/lib/prisma.js";
import { approvePolicyVersion } from "../../apps/api/src/services/qualification.service.js";

if (process.env.ORDERZHOUSE_ENVIRONMENT === "production" || process.env.NODE_ENV === "production" || !/staging/.test(process.env.DATABASE_URL ?? "")) {
  throw new Error("This seed only runs against a staging database.");
}

// Ids are cuid-shaped because the admin routes accept nothing else.
const COURSE = "cstagingcontentwriting";
const accounts: Record<string, string> = {};
async function account(id: string, role: "SUPER_ADMIN" | "STUDENT", login = true) {
  const password = randomBytes(12).toString("base64url");
  const data = { email: `${id}@staging.invalid`, fullName: `Synthetic ${id}`, passwordHash: await argon2.hash(password), role, status: "ACTIVE" as const };
  await prisma.user.upsert({ where: { id }, create: { id, ...data }, update: data });
  if (login) accounts[data.email] = password;
}
await account("cstagingissuer", "SUPER_ADMIN", false);
await account("cstagingadmin", "SUPER_ADMIN");
for (const n of [1, 2, 3, 4]) await account(`cstagingstudent${n}`, "STUDENT");

if (!(await prisma.course.findUnique({ where: { id: COURSE } }))) {
  const category = await prisma.category.upsert({ where: { slug: "staging" }, create: { name: "Staging", slug: "staging" }, update: {} });
  await prisma.course.create({ data: { id: COURSE, title: "دورة اختبار التكامل (بيانات وهمية)", slug: COURSE, description: "محتوى وهمي لاختبار الربط فقط.", pricingType: "PAID", price: 1, status: "PUBLISHED", categoryId: category.id, createdById: "cstagingadmin" } });
  const section = await prisma.courseSection.create({ data: { courseId: COURSE, title: "الوحدة الأولى", sortOrder: 0 } });
  const lessons = [];
  // A short public video; the learner has to play it in the web player.
  for (const i of [1, 2]) lessons.push(await prisma.lesson.create({ data: { courseId: COURSE, sectionId: section.id, title: `درس تجريبي ${i}`, status: "PUBLISHED", sortOrder: i, isRequired: true, youtubeVideoId: "jNQXAC9IVRw", youtubeUrl: "https://www.youtube.com/watch?v=jNQXAC9IVRw", durationSeconds: 19 } }));
  const task = await prisma.practicalAssignment.create({ data: { courseId: COURSE, lessonId: lessons[0]!.id, title: "مهمة تجريبية", instructions: "اكتب فقرة قصيرة.", status: "PUBLISHED", modelAnswerText: "فقرة نموذجية وهمية.", sortOrder: 0 } });
  const v = await prisma.practicalAssignmentVersion.create({ data: { assignmentId: task.id, version: 1, instructions: "اكتب فقرة قصيرة.", modelAnswerText: "فقرة نموذجية وهمية.", rubricJson: [{ key: "quality", title: "الجودة", description: "", satisfactory: "", maxPoints: 100 }], passThreshold: 80 } });
  await prisma.practicalAssignment.update({ where: { id: task.id }, data: { publishedVersionId: v.id } });
  await prisma.assessment.create({
    data: {
      courseId: COURSE, scope: "COURSE_FINAL", deliveryMode: "QUIZ", title: "اختبار تجريبي", isEnabled: true, passingScore: 80, maxAttempts: 3, allowAnswerReview: false,
      questions: { create: [{ questionText: "سؤال وهمي: اختر «صح».", questionType: "TRUE_FALSE", choices: { create: [{ choiceText: "صح", isCorrect: true, sortOrder: 0 }, { choiceText: "خطأ", isCorrect: false, sortOrder: 1 }] } }] },
    },
  });
  await prisma.courseQualificationPolicy.create({ data: { courseId: COURSE, enabled: true, professionalTrack: true } });
}
const state = await approvePolicyVersion(COURSE, "Synthetic staging course", "cstagingadmin");
console.log(JSON.stringify({ courseId: COURSE, policyVersion: state.approvedVersion, accounts }, null, 2));
await prisma.$disconnect();
