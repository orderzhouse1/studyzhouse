import type { Metadata } from "next";

import { AcademicReviewWorkspace } from "@/components/admin/learning/academic-review-workspace";

export const metadata: Metadata = { title: "المراجعة الأكاديمية" };

export default function Page(): React.ReactElement {
  return <AcademicReviewWorkspace root="/super-admin" />;
}
