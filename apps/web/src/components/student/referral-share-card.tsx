"use client";

import { Check, Copy, Share2 } from "lucide-react";
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  absoluteReferralUrl,
  fetchCourseReferralLink,
  fetchReferralProgram,
  formatReferralRate,
  type CourseReferralLink,
} from "@/lib/referral-api";

export function ReferralShareCard({
  courseId,
}: {
  courseId: string;
}): React.ReactElement | null {
  const [enabled, setEnabled] = useState(false);
  const [link, setLink] = useState<CourseReferralLink | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const program = await fetchReferralProgram();
        if (cancelled) return;
        if (!program.enabled) {
          setEnabled(false);
          setLoading(false);
          return;
        }
        setEnabled(true);
        const data = await fetchCourseReferralLink(courseId);
        if (!cancelled) setLink(data);
      } catch (e) {
        if (!cancelled) {
          setError(
            e instanceof Error ? e.message : "تعذّر تحميل رابط المشاركة.",
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [courseId]);

  if (loading || !enabled || (!link && !error)) return null;

  const url = link ? absoluteReferralUrl(link.path) : "";

  async function copy(): Promise<void> {
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("تعذّر النسخ.");
    }
  }

  async function share(): Promise<void> {
    if (!url || !link) return;
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({
          title: link.course.title,
          text: `انضم معي إلى ${link.course.title} على ستاديز هاوس`,
          url,
        });
        return;
      } catch {
        // Fall through to copy.
      }
    }
    await copy();
  }

  return (
    <section className="rounded-2xl border border-primary/25 bg-primary/[0.04] p-4 shadow-sm ring-1 ring-primary/15">
      <h3 className="text-sm font-bold text-heading">شارك الكورس واربح</h3>
      <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
        احصل على{" "}
        {link ? formatReferralRate(link.commissionRate) : "15%"} عمولة عندما
        يشتري أحد أصدقائك هذا الكورس من رابطك.
      </p>

      {error ? (
        <p className="mt-2 text-[0.6875rem] text-amber-700">{error}</p>
      ) : null}

      {link ? (
        <>
          <p className="mt-3 break-all rounded-xl border border-border/70 bg-background/80 px-3 py-2 text-[0.6875rem] text-heading/90">
            {url}
          </p>
          <p className="mt-2 text-[0.6875rem] text-muted-foreground">
            العمولة المتوقعة تقريباً:{" "}
            <span className="font-semibold text-heading">
              {link.expectedCommission} {link.course.currency}
            </span>{" "}
            عند شراء بالسعر الحالي ({link.course.price} {link.course.currency}).
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button type="button" size="sm" onClick={() => void copy()}>
              {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? "تم النسخ" : "نسخ الرابط"}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => void share()}
            >
              <Share2 className="h-3.5 w-3.5" />
              مشاركة
            </Button>
          </div>
          <p className="mt-3 text-[0.65rem] leading-relaxed text-muted-foreground">
            تُحتسب العمولة فقط بعد تأكيد الدفع الفعلي، وليست عن النقرات أو
            التسجيل. نافذة الإحالة محدودة، وتخضع الأرباح لفترة احتجاز قبل السحب.
          </p>
        </>
      ) : null}
    </section>
  );
}
