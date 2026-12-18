import type { Metadata } from "next";

import { PracticalCourseManager } from "@/components/admin/learning/practical-course-manager";

export const metadata: Metadata = { title: "إدارة المهام العملية" };

export default async function Page({ params }: { params: Promise<{ courseId: string }> }): Promise<React.ReactElement> {
  const { courseId } = await params;
  return <PracticalCourseManager courseId={courseId} root="/super-admin" />;
}
