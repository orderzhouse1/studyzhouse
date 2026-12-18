"use client";

import { useEffect, useState } from "react";

import { ReferralShareCard } from "@/components/student/referral-share-card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  bindReferralVisitor,
  commissionStatusLabelAr,
  fetchStudentReferralDashboard,
  formatReferralRate,
  getOrCreateVisitorKey,
  submitReferralWithdrawal,
  type ReferralDashboard,
} from "@/lib/referral-api";
import { StudentApiError } from "@/lib/student-client-api";

export function StudentReferralsPageClient(): React.ReactElement {
  const [data, setData] = useState<ReferralDashboard | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [amount, setAmount] = useState("");
  const [payoutDetails, setPayoutDetails] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  async function load(): Promise<void> {
    setLoading(true);
    setError(null);
    try {
      const visitorKey = getOrCreateVisitorKey();
      if (visitorKey) await bindReferralVisitor(visitorKey);
      const dashboard = await fetchStudentReferralDashboard();
      setData(dashboard);
    } catch (e) {
      setError(
        e instanceof StudentApiError
          ? e.message
          : "تعذّر تحميل أرباح الإحالات.",
      );
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function onWithdraw(): Promise<void> {
    setSubmitting(true);
    setNotice(null);
    setError(null);
    try {
      await submitReferralWithdrawal({
        amount: amount.trim(),
        payoutMethod: "CLIQ",
        payoutDetails: payoutDetails.trim() || undefined,
      });
      setNotice("تم إرسال طلب السحب للمراجعة.");
      setAmount("");
      await load();
    } catch (e) {
      setError(
        e instanceof StudentApiError ? e.message : "تعذّر إرسال طلب السحب.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) {
    return (
      <p className="text-sm text-muted-foreground">جاري تحميل أرباح الإحالات…</p>
    );
  }

  if (!data) {
    return (
      <p className="text-sm text-destructive">
        {error ?? "تعذّر تحميل الصفحة."}
      </p>
    );
  }

  if (!data.program.enabled) {
    return (
      <section className="rounded-2xl border border-border bg-card p-5">
        <h1 className="text-lg font-bold text-heading">أرباحي من الإحالات</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          برنامج الإحالات غير مفعّل حالياً.
        </p>
      </section>
    );
  }

  const { balances } = data;

  return (
    <div className="space-y-5">
      <header>
        <h1 className="text-xl font-bold text-heading">أرباحي من الإحالات</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          عمولة افتراضية {formatReferralRate(data.program.defaultCommissionRate)}{" "}
          بعد شراء مؤكد عبر رابطك. فترة الاحتجاز:{" "}
          {data.program.holdingPeriodDays} يوماً قبل السحب.
        </p>
      </header>

      {error ? <p className="text-sm text-destructive">{error}</p> : null}
      {notice ? <p className="text-sm text-emerald-700">{notice}</p> : null}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[
          ["إجمالي الأرباح", balances.totalEarned],
          ["الأرباح المعلقة", balances.pending],
          ["الأرباح المتاحة", balances.available],
          ["الأرباح المدفوعة", balances.paid],
        ].map(([label, value]) => (
          <div
            key={label}
            className="rounded-2xl border border-border/80 bg-card p-4"
          >
            <p className="text-[0.6875rem] text-muted-foreground">{label}</p>
            <p className="mt-1 text-lg font-bold text-heading">
              {value} {balances.currency}
            </p>
          </div>
        ))}
      </div>

      <p className="text-sm text-muted-foreground">
        عدد المبيعات الناجحة:{" "}
        <span className="font-semibold text-heading">
          {balances.successfulSales}
        </span>
      </p>

      <section className="space-y-3">
        <h2 className="text-sm font-bold text-heading">كورساتي القابلة للمشاركة</h2>
        {data.eligibleCourses.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            لا توجد كورسات مدفوعة مؤهلة للمشاركة بعد.
          </p>
        ) : (
          data.eligibleCourses.map((course) => (
            <ReferralShareCard key={course.courseId} courseId={course.courseId} />
          ))
        )}
      </section>

      <section className="rounded-2xl border border-border bg-card p-4">
        <h2 className="text-sm font-bold text-heading">سجل العمولات</h2>
        {data.commissions.length === 0 ? (
          <p className="mt-2 text-sm text-muted-foreground">لا عمولات بعد.</p>
        ) : (
          <ul className="mt-3 divide-y divide-border/70">
            {data.commissions.map((row) => (
              <li
                key={row.id}
                className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm"
              >
                <div>
                  <p className="font-medium text-heading">{row.course.title}</p>
                  <p className="text-[0.6875rem] text-muted-foreground">
                    {new Date(row.createdAt).toLocaleDateString("ar-EG")} ·{" "}
                    {commissionStatusLabelAr(row.status)}
                  </p>
                </div>
                <p className="font-semibold text-heading">
                  {row.remainingAmount} {row.currency}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="rounded-2xl border border-border bg-card p-4">
        <h2 className="text-sm font-bold text-heading">طلب سحب الأرباح</h2>
        <p className="mt-1 text-xs text-muted-foreground">
          الحد الأدنى: {data.program.minWithdrawalAmount} {balances.currency}.
          السحب يدوي بعد مراجعة الإدارة — لا تحويلات تلقائية في هذه المرحلة.
        </p>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="wd-amount">المبلغ</Label>
            <Input
              id="wd-amount"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder={balances.available}
              className="rounded-xl"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="wd-cliq">تفاصيل CliQ / التحويل</Label>
            <Input
              id="wd-cliq"
              value={payoutDetails}
              onChange={(e) => setPayoutDetails(e.target.value)}
              placeholder="اسم المستلم أو معرّف CliQ"
              className="rounded-xl"
            />
          </div>
        </div>
        <Button
          type="button"
          className="mt-3"
          disabled={submitting || !amount.trim()}
          onClick={() => void onWithdraw()}
        >
          {submitting ? "جاري الإرسال…" : "إرسال طلب السحب"}
        </Button>
      </section>
    </div>
  );
}
