import type { Metadata } from "next";

import { CertificateVerificationClient } from "@/components/certificates/certificate-verification-client";

export const metadata: Metadata = {
  title: "التحقق من الشهادة",
};

export default async function CertificateVerifyPage({
  params,
}: {
  params: Promise<{ verificationCode: string }>;
}): Promise<React.ReactElement> {
  const { verificationCode } = await params;
  return (
    <CertificateVerificationClient verificationCode={verificationCode} />
  );
}
