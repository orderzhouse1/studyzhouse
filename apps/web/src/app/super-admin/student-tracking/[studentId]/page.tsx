import type { Metadata } from "next";

import { StudentTrackingWorkspace } from "@/components/admin/learning/student-tracking-workspace";

export const metadata: Metadata = { title: "ملف متابعة الطالب" };

export default async function Page({ params }: { params: Promise<{ studentId: string }> }): Promise<React.ReactElement> {
  const { studentId } = await params;
  return <StudentTrackingWorkspace studentId={studentId} root="/super-admin" />;
}
