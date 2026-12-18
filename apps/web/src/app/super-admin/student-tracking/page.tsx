import type { Metadata } from "next";

import { StudentTrackingSearch } from "@/components/admin/learning/student-tracking-search";

export const metadata: Metadata = { title: "مركز متابعة الطلاب" };

export default function Page(): React.ReactElement {
  return <StudentTrackingSearch root="/super-admin" />;
}
