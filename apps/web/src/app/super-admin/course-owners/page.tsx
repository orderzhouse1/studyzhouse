import type { Metadata } from "next";

import { CourseOwnersAdminPanel } from "@/components/course-owners/course-owners-admin-panel";

export const metadata: Metadata = {
  title: "أصحاب الدورات",
};

export default function SuperAdminCourseOwnersPage(): React.ReactElement {
  return <CourseOwnersAdminPanel />;
}
