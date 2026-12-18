import type { Metadata } from "next";

import { SuperAdminAssessmentSubmissionsPanel } from "@/components/super-admin/super-admin-assessment-submissions-panel";

export const metadata: Metadata = {
  title: "نتائج الاختبارات — المدير الأعلى",
};

export default function SuperAdminAssessmentSubmissionsPage(): React.ReactElement {
  return <SuperAdminAssessmentSubmissionsPanel />;
}
