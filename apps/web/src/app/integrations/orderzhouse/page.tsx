import type { Metadata } from "next";

import { OrderzhouseGrantLanding } from "@/components/student/orderzhouse-grant-landing";

export const metadata: Metadata = {
  title: "ربط حساب OrderzHouse",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default function OrderzhouseLandingPage(): React.ReactElement {
  return <OrderzhouseGrantLanding />;
}
