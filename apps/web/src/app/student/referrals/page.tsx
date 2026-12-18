import type { Metadata } from "next";

import { StudentReferralsPageClient } from "@/components/student/student-referrals-page-client";

export const metadata: Metadata = {
  title: "أرباحي من الإحالات",
};

export default function StudentReferralsPage(): React.ReactElement {
  return <StudentReferralsPageClient />;
}
