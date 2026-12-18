"use client";

import { Loader2 } from "lucide-react";
import { useEffect, useState } from "react";

import { CertificateSchemaNotReadyBanner } from "@/components/certificates/certificate-schema-not-ready-banner";
import {
  CertificateVerificationCard,
  CertificateVerificationEmpty,
} from "@/components/certificates/certificate-verification-card";
import {
  PUBLIC_VERIFICATION_MESSAGES,
  publicVerificationLeaksPrivateData,
  resolvePublicVerificationUiState,
} from "@/lib/certificate-ui";
import {
  PublicCertificateApiError,
  verifyCertificate,
  type PublicCertificateVerification,
} from "@/lib/public-certificate-api";

export function CertificateVerificationClient({
  verificationCode,
}: {
  verificationCode: string;
}): React.ReactElement {
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<PublicCertificateVerification | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [unsafe, setUnsafe] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function run(): Promise<void> {
      setLoading(true);
      setData(null);
      setErrorCode(null);
      setUnsafe(false);
      try {
        const result = await verifyCertificate(verificationCode);
        if (cancelled) return;
        if (
          publicVerificationLeaksPrivateData(
            result as unknown as Record<string, unknown>,
          )
        ) {
          setUnsafe(true);
          setErrorCode("NOT_FOUND");
          return;
        }
        setData(result);
      } catch (e) {
        if (cancelled) return;
        if (e instanceof PublicCertificateApiError) {
          setErrorCode(e.code ?? "NOT_FOUND");
        } else {
          setErrorCode("NOT_FOUND");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void run();
    return () => {
      cancelled = true;
    };
  }, [verificationCode]);

  const state = resolvePublicVerificationUiState({
    loading,
    errorCode,
    valid: data?.valid ?? null,
    status: data?.status ?? null,
  });

  return (
    <div className="mx-auto w-full max-w-xl space-y-4 px-4 py-10 sm:px-6">
      <header className="space-y-1 text-center">
        <p className="text-xs font-semibold text-primary">StudyzHouse</p>
        <h1 className="text-2xl font-bold text-heading">التحقق من الشهادة</h1>
        <p className="text-xs text-muted-foreground">
          رمز التحقق:{" "}
          <span className="font-mono" dir="ltr">
            {verificationCode}
          </span>
        </p>
      </header>

      {state === "loading" ? (
        <p className="flex items-center justify-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          {PUBLIC_VERIFICATION_MESSAGES.loading}
        </p>
      ) : null}

      {state === "schema_not_ready" ? (
        <CertificateSchemaNotReadyBanner
          message={PUBLIC_VERIFICATION_MESSAGES.schemaNotReady}
        />
      ) : null}

      {state === "active" && data ? (
        <CertificateVerificationCard data={data} variant="active" />
      ) : null}

      {state === "revoked" && data ? (
        <CertificateVerificationCard data={data} variant="revoked" />
      ) : null}

      {state === "invalid" || unsafe ? (
        <CertificateVerificationEmpty
          title={PUBLIC_VERIFICATION_MESSAGES.invalid}
        />
      ) : null}
    </div>
  );
}
