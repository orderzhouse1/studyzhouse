import type { Metadata } from "next";

import { OrderzhouseConfirmPanel } from "@/components/student/orderzhouse-confirm-panel";

export const metadata: Metadata = {
  title: "تأكيد ربط حساب OrderzHouse",
};

export default function StudentOrderzhousePage(): React.ReactElement {
  return <OrderzhouseConfirmPanel />;
}
