import type { Metadata } from "next";

import { StudentCertificatesPanel } from "@/components/student/student-certificates-panel";

export const metadata: Metadata = {
  title: "شهاداتي",
};

export default function StudentCertificatesPage(): React.ReactElement {
  return <StudentCertificatesPanel />;
}
