import type { Metadata } from "next";

import { OrderzhouseLinksSupport } from "@/components/admin/learning/orderzhouse-links-support";

export const metadata: Metadata = { title: "ربط OrderzHouse" };

export default function Page(): React.ReactElement {
  return <OrderzhouseLinksSupport />;
}
