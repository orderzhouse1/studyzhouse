import type { Metadata } from "next";

import { SuperAdminReferralsPanel } from "@/components/super-admin/super-admin-referrals-panel";

export const metadata: Metadata = {
  title: "الإحالات — المدير الأعلى",
};

export default function SuperAdminReferralsPage(): React.ReactElement {
  return <SuperAdminReferralsPanel />;
}
