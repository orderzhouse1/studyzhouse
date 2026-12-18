import type { Metadata } from "next";

import { PracticalOverview } from "@/components/admin/learning/practical-overview";

export const metadata: Metadata = { title: "المهام العملية" };

export default function Page(): React.ReactElement {
  return <PracticalOverview root="/super-admin" />;
}
