import type { Metadata } from "next";

import { CourseOwnerDashboard } from "@/components/course-owner/course-owner-dashboard";

export const metadata: Metadata = {
  title: "لوحة صاحب الدورة",
};

export default function CourseOwnerPage(): React.ReactElement {
  return <CourseOwnerDashboard />;
}
