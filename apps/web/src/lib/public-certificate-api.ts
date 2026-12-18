import type { PublicCertificateVerification } from "@studyhouse/shared";

type Envelope<T> = { success: true; data: T };
type ErrorEnvelope = {
  success?: boolean;
  error?: { message?: string; code?: string };
};

export const CERTIFICATE_SCHEMA_NOT_READY = "CERTIFICATE_SCHEMA_NOT_READY";

export class PublicCertificateApiError extends Error {
  constructor(
    message: string,
    public readonly code?: string,
  ) {
    super(message);
    this.name = "PublicCertificateApiError";
  }
}

export async function verifyCertificate(
  verificationCode: string,
): Promise<PublicCertificateVerification> {
  const res = await fetch(
    `/api/v1/public/certificates/verify/${encodeURIComponent(verificationCode)}`,
    {
      method: "GET",
      headers: { Accept: "application/json" },
    },
  );

  let json: Envelope<PublicCertificateVerification> & ErrorEnvelope | null =
    null;
  try {
    json = (await res.json()) as Envelope<PublicCertificateVerification> &
      ErrorEnvelope;
  } catch {
    json = null;
  }

  if (!res.ok) {
    throw new PublicCertificateApiError(
      json?.error?.message ?? "تعذّر التحقق من الشهادة.",
      json?.error?.code,
    );
  }

  return (json as Envelope<PublicCertificateVerification>).data;
}

export type { PublicCertificateVerification };
