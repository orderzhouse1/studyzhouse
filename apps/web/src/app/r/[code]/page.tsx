"use client";

import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import {
  getOrCreateVisitorKey,
  persistReferralCode,
  trackReferralCode,
} from "@/lib/referral-api";

/**
 * Public referral landing: captures attribution then redirects to the course page.
 */
export default function ReferralLandingPage(): React.ReactElement {
  const params = useParams<{ code: string }>();
  const router = useRouter();
  const [message, setMessage] = useState("جاري تجهيز رابط الكورس…");

  useEffect(() => {
    const code = params?.code;
    if (!code) {
      setMessage("رابط الإحالة غير صالح.");
      return;
    }
    let cancelled = false;
    void (async () => {
      persistReferralCode(code);
      const visitorKey = getOrCreateVisitorKey();
      const tracked = await trackReferralCode(code, visitorKey || undefined);
      if (cancelled) return;
      if (tracked.tracked && tracked.courseSlug) {
        router.replace(`/courses/${encodeURIComponent(tracked.courseSlug)}?ref=${encodeURIComponent(code)}`);
        return;
      }
      try {
        const res = await fetch(
          `/api/v1/referrals/codes/${encodeURIComponent(code)}`,
        );
        if (!res.ok) {
          setMessage("رابط الإحالة غير صالح أو منتهٍ.");
          return;
        }
        const json = (await res.json()) as {
          data?: { course?: { slug?: string } };
        };
        const slug = json.data?.course?.slug;
        if (slug) {
          router.replace(
            `/courses/${encodeURIComponent(slug)}?ref=${encodeURIComponent(code)}`,
          );
          return;
        }
      } catch {
        // fallthrough
      }
      setMessage("تعذّر فتح رابط الإحالة.");
    })();
    return () => {
      cancelled = true;
    };
  }, [params?.code, router]);

  return (
    <main className="mx-auto flex min-h-[50vh] max-w-lg items-center justify-center px-4" dir="rtl">
      <p className="text-sm text-muted-foreground">{message}</p>
    </main>
  );
}
