import type { Metadata } from "next";

import { AdminCertificatesPageClient } from "@/components/admin/certificates/admin-certificates-page-client";

export const metadata: Metadata = {
  title: "الشهادات",
};

export default function AdminCertificatesPage(): React.ReactElement {
  return <AdminCertificatesPageClient />;
}
