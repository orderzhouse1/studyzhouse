/**
 * Seeds SYNTHETIC QA data into the isolated local dev DB only.
 * Refuses to run unless DATABASE_URL points at localhost.
 */
import { CourseStatus, EnrollmentSource, EnrollmentStatus, LessonStatus, PricingType, PrismaClient, UserRole, UserStatus } from "@prisma/client";
import argon2 from "argon2";

const url = process.env.DATABASE_URL ?? "";
if (!/@(localhost|127\.0\.0\.1):/.test(url)) throw new Error("Refusing: DATABASE_URL is not local.");
const prisma = new PrismaClient();
const PASSWORD = "QaLocal!2026";

async function user(email: string, fullName: string, role: UserRole) {
  const passwordHash = await argon2.hash(PASSWORD);
  return prisma.user.upsert({ where: { email }, update: {}, create: { email, fullName, role, status: UserStatus.ACTIVE, passwordHash, phone: role === "STUDENT" ? "+962790000001" : null } });
}

async function main() {
  const admin = await user("qa-admin@studyzhouse.local", "مشرف الاختبار", UserRole.ADMIN);
  await user("qa-super@studyzhouse.local", "المدير العام للاختبار", UserRole.SUPER_ADMIN);
  const student = await user("qa-student@studyzhouse.local", "طالب الاختبار", UserRole.STUDENT);
  await user("qa-student2@studyzhouse.local", "طالبة ثانية", UserRole.STUDENT);
  const slug = "qa-content-writing";
  let course = await prisma.course.findUnique({ where: { slug } });
  if (!course) {
    course = await prisma.course.create({
      data: { title: "[QA] كتابة المحتوى الاحترافية", slug, description: "كورس اختبار داخلي — غير عام.", status: CourseStatus.PUBLISHED, pricingType: PricingType.FREE, createdById: admin.id, publishedAt: new Date() },
    });
    const sec = await prisma.courseSection.create({ data: { courseId: course.id, title: "أساسيات كتابة المحتوى", sortOrder: 0 } });
    await prisma.lesson.createMany({
      data: [
        { courseId: course.id, sectionId: sec.id, title: "مقدمة في كتابة المقالات", status: LessonStatus.PUBLISHED, sortOrder: 0, youtubeVideoId: "aqz-KE-bpKQ", durationSeconds: 635 },
        { courseId: course.id, sectionId: sec.id, title: "كتابة مقال SEO", status: LessonStatus.PUBLISHED, sortOrder: 1, youtubeVideoId: "aqz-KE-bpKQ", durationSeconds: 635 },
      ],
    });
  }
  for (const s of [student]) {
    await prisma.enrollment.upsert({ where: { studentId_courseId: { studentId: s.id, courseId: course.id } }, update: {}, create: { studentId: s.id, courseId: course.id, source: EnrollmentSource.FREE, status: EnrollmentStatus.ACTIVE } });
  }
  console.log("seeded", { courseId: course.id, password: "(see script)" });
}
main().finally(() => prisma.$disconnect());
