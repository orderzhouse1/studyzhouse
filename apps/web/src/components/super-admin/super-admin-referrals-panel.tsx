"use client";

import { useCallback, useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AdminApiError, adminFetchJson } from "@/lib/courses-client-api";
import { formatReferralRate } from "@/lib/referral-api";

type Dashboard = {
  program: {
    enabled: boolean;
    defaultCommissionRate: string;
    attributionWindowDays: number;
    holdingPeriodDays: number;
    minWithdrawalAmount: string;
  };
  totals: {
    attributableRevenue: string;
    commissionsGenerated: string;
    pending: string;
    available: string;
    paid: string;
    reversed: string;
    attributions: number;
    commissionsCount: number;
    suspiciousCount: number;
  };
  withdrawals: Array<{ status: string; count: number; amount: string }>;
};

type CommissionRow = {
  id: string;
  status: string;
  course: { id: string; title: string; slug: string };
  referrer: { id: string; fullName: string; email: string };
  buyer: { id: string; fullName: string };
  baseAmount: string;
  rateApplied: string;
  commissionAmount: string;
  remainingAmount: string;
  currency: string;
  suspiciousFlag: boolean;
  createdAt: string;
};

type WithdrawalRow = {
  id: string;
  status: string;
  amount: string;
  currency: string;
  payoutMethod: string | null;
  payoutDetails: string | null;
  student: { id: string; fullName: string; email: string };
  createdAt: string;
};

type CoursePerf = {
  course: { id: string; title: string; slug: string };
  sales: number;
  revenue: string;
  commissions: string;
};

export function SuperAdminReferralsPanel(): React.ReactElement {
  const [dashboard, setDashboard] = useState<Dashboard | null>(null);
  const [commissions, setCommissions] = useState<CommissionRow[]>([]);
  const [withdrawals, setWithdrawals] = useState<WithdrawalRow[]>([]);
  const [performance, setPerformance] = useState<CoursePerf[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [rateInput, setRateInput] = useState("0.15");
  const [holdingInput, setHoldingInput] = useState("14");
  const [courseIdConfig, setCourseIdConfig] = useState("");
  const [courseRate, setCourseRate] = useState("");
  const [courseMaxRate, setCourseMaxRate] = useState("0.15");
  const [courseEligible, setCourseEligible] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [dash, comm, wd, perf] = await Promise.all([
        adminFetchJson<{ success: true; data: Dashboard }>(
          "/super-admin/referrals/dashboard",
        ),
        adminFetchJson<{ success: true; data: { items: CommissionRow[] } }>(
          "/super-admin/referrals/commissions?limit=40",
        ),
        adminFetchJson<{ success: true; data: { items: WithdrawalRow[] } }>(
          "/super-admin/referrals/withdrawals",
        ),
        adminFetchJson<{ success: true; data: { items: CoursePerf[] } }>(
          "/super-admin/referrals/courses/performance",
        ),
      ]);
      setDashboard(dash.data);
      setRateInput(dash.data.program.defaultCommissionRate);
      setHoldingInput(String(dash.data.program.holdingPeriodDays));
      setCommissions(comm.data.items);
      setWithdrawals(wd.data.items);
      setPerformance(perf.data.items);
    } catch (e) {
      setError(
        e instanceof AdminApiError
          ? e.message
          : "تعذّر تحميل لوحة الإحالات.",
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function patchProgram(patch: Record<string, unknown>): Promise<void> {
    setNotice(null);
    setError(null);
    try {
      await adminFetchJson("/super-admin/referrals/program", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      setNotice("تم تحديث إعدادات البرنامج.");
      await load();
    } catch (e) {
      setError(e instanceof AdminApiError ? e.message : "فشل التحديث.");
    }
  }

  async function reviewWithdrawal(
    id: string,
    action: "APPROVE" | "REJECT" | "MARK_PAID",
  ): Promise<void> {
    setNotice(null);
    setError(null);
    try {
      await adminFetchJson(`/super-admin/referrals/withdrawals/${id}/review`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          payoutReference:
            action === "MARK_PAID"
              ? `manual-${Date.now()}`
              : undefined,
          rejectionReason:
            action === "REJECT" ? "مرفوض بعد المراجعة" : undefined,
        }),
      });
      setNotice(
        action === "MARK_PAID"
          ? "تم تسجيل الدفع اليدوي."
          : action === "APPROVE"
            ? "تم اعتماد طلب السحب."
            : "تم رفض طلب السحب.",
      );
      await load();
    } catch (e) {
      setError(e instanceof AdminApiError ? e.message : "فشل إجراء السحب.");
    }
  }

  async function reverseCommission(id: string): Promise<void> {
    setNotice(null);
    setError(null);
    try {
      await adminFetchJson(`/super-admin/referrals/commissions/${id}/reverse`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: "ADMIN_MANUAL_REVERSE" }),
      });
      setNotice("تم عكس العمولة.");
      await load();
    } catch (e) {
      setError(e instanceof AdminApiError ? e.message : "فشل عكس العمولة.");
    }
  }

  async function saveCourseConfig(): Promise<void> {
    if (!courseIdConfig.trim()) return;
    setNotice(null);
    setError(null);
    try {
      await adminFetchJson(
        `/super-admin/referrals/courses/${encodeURIComponent(courseIdConfig.trim())}/config`,
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            isEligible: courseEligible,
            commissionRate: courseRate.trim()
              ? Number(courseRate.trim())
              : null,
            maxCommissionRate: courseMaxRate.trim()
              ? Number(courseMaxRate.trim())
              : null,
          }),
        },
      );
      setNotice("تم حفظ إعداد الكورس.");
      await load();
    } catch (e) {
      setError(e instanceof AdminApiError ? e.message : "فشل حفظ إعداد الكورس.");
    }
  }

  if (loading && !dashboard) {
    return <p className="text-sm text-muted-foreground">جاري التحميل…</p>;
  }

  return (
    <div className="space-y-6" dir="rtl">
      <header>
        <h1 className="text-xl font-bold text-heading">إدارة الإحالات</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          برنامج إحالة أحادي المستوى — عمولات بعد دفع مؤكد فقط، بدون تحويلات
          تلقائية.
        </p>
      </header>

      {error ? <p className="text-sm text-destructive">{error}</p> : null}
      {notice ? <p className="text-sm text-emerald-700">{notice}</p> : null}

      {dashboard ? (
        <>
          <section className="rounded-2xl border border-border bg-card p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-sm font-bold text-heading">حالة البرنامج</p>
                <p className="text-xs text-muted-foreground">
                  {dashboard.program.enabled ? "مفعّل" : "معطّل (الافتراضي)"} ·
                  نافذة الإحالة {dashboard.program.attributionWindowDays} يوماً ·
                  احتجاز {dashboard.program.holdingPeriodDays} يوماً
                </p>
              </div>
              <Button
                type="button"
                variant={dashboard.program.enabled ? "outline" : "default"}
                onClick={() =>
                  void patchProgram({ enabled: !dashboard.program.enabled })
                }
              >
                {dashboard.program.enabled ? "تعطيل البرنامج" : "تفعيل البرنامج"}
              </Button>
            </div>
            <div className="mt-4 grid gap-3 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label>نسبة العمولة الافتراضية</Label>
                <Input
                  value={rateInput}
                  onChange={(e) => setRateInput(e.target.value)}
                  className="rounded-xl"
                />
              </div>
              <div className="space-y-1.5">
                <Label>أيام الاحتجاز</Label>
                <Input
                  value={holdingInput}
                  onChange={(e) => setHoldingInput(e.target.value)}
                  className="rounded-xl"
                />
              </div>
              <div className="flex items-end">
                <Button
                  type="button"
                  onClick={() =>
                    void patchProgram({
                      defaultCommissionRate: Number(rateInput),
                      holdingPeriodDays: Number(holdingInput) || 14,
                    })
                  }
                >
                  حفظ الإعدادات
                </Button>
              </div>
            </div>
            <p className="mt-2 text-xs text-muted-foreground">
              النسبة الحالية المعروضة:{" "}
              {formatReferralRate(dashboard.program.defaultCommissionRate)}
            </p>
          </section>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {[
              ["إيراد الإحالات", dashboard.totals.attributableRevenue],
              ["عمولات مولّدة", dashboard.totals.commissionsGenerated],
              ["معلقة", dashboard.totals.pending],
              ["متاحة", dashboard.totals.available],
              ["مدفوعة", dashboard.totals.paid],
              ["مسترجعة", dashboard.totals.reversed],
            ].map(([label, value]) => (
              <div
                key={label}
                className="rounded-2xl border border-border/80 bg-card p-4"
              >
                <p className="text-[0.6875rem] text-muted-foreground">{label}</p>
                <p className="mt-1 text-lg font-bold text-heading">{value} JOD</p>
              </div>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">
            إحالات مسجّلة: {dashboard.totals.attributions} · عمولات:{" "}
            {dashboard.totals.commissionsCount} · مشبوهة:{" "}
            {dashboard.totals.suspiciousCount}
          </p>
        </>
      ) : null}

      <section className="rounded-2xl border border-border bg-card p-4">
        <h2 className="text-sm font-bold text-heading">إعداد كورس (تفعيل صريح)</h2>
        <p className="mt-1 text-xs text-muted-foreground">
          الكورسات غير مهيّأة افتراضياً. التفعيل يتطلب سقف هامش معتمد ولا يغيّر
          أسعار الكورس أو ترتيبات إيراد المدرّب.
        </p>
        <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <div className="space-y-1.5 lg:col-span-2">
            <Label>معرّف الكورس</Label>
            <Input
              value={courseIdConfig}
              onChange={(e) => setCourseIdConfig(e.target.value)}
              className="rounded-xl"
            />
          </div>
          <div className="space-y-1.5">
            <Label>نسبة مخصّصة (اختياري)</Label>
            <Input
              value={courseRate}
              onChange={(e) => setCourseRate(e.target.value)}
              placeholder="0.15"
              className="rounded-xl"
            />
          </div>
          <div className="space-y-1.5">
            <Label>سقف الهامش (إلزامي للتفعيل)</Label>
            <Input
              value={courseMaxRate}
              onChange={(e) => setCourseMaxRate(e.target.value)}
              placeholder="0.15"
              className="rounded-xl"
            />
          </div>
          <div className="flex items-end gap-2">
            <label className="flex items-center gap-2 text-xs">
              <input
                type="checkbox"
                checked={courseEligible}
                onChange={(e) => setCourseEligible(e.target.checked)}
              />
              مؤهل
            </label>
            <Button type="button" onClick={() => void saveCourseConfig()}>
              حفظ
            </Button>
          </div>
        </div>
      </section>

      <section className="rounded-2xl border border-border bg-card p-4">
        <h2 className="text-sm font-bold text-heading">أداء الكورسات</h2>
        {performance.length === 0 ? (
          <p className="mt-2 text-sm text-muted-foreground">لا بيانات بعد.</p>
        ) : (
          <ul className="mt-3 divide-y divide-border/70">
            {performance.map((row) => (
              <li
                key={row.course.id}
                className="flex flex-wrap justify-between gap-2 py-2 text-sm"
              >
                <span className="font-medium text-heading">{row.course.title}</span>
                <span className="text-muted-foreground">
                  {row.sales} مبيعات · إيراد {row.revenue} · عمولات{" "}
                  {row.commissions}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="rounded-2xl border border-border bg-card p-4">
        <h2 className="text-sm font-bold text-heading">طلبات السحب</h2>
        {withdrawals.length === 0 ? (
          <p className="mt-2 text-sm text-muted-foreground">لا طلبات.</p>
        ) : (
          <ul className="mt-3 space-y-3">
            {withdrawals.map((w) => (
              <li
                key={w.id}
                className="rounded-xl border border-border/70 p-3 text-sm"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-medium text-heading">
                      {w.student.fullName} · {w.amount} {w.currency}
                    </p>
                    <p className="text-[0.6875rem] text-muted-foreground">
                      {w.status} · {w.payoutDetails ?? "—"} ·{" "}
                      {new Date(w.createdAt).toLocaleDateString("ar-EG")}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {w.status === "PENDING" ? (
                      <>
                        <Button
                          type="button"
                          size="sm"
                          onClick={() => void reviewWithdrawal(w.id, "APPROVE")}
                        >
                          اعتماد
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => void reviewWithdrawal(w.id, "REJECT")}
                        >
                          رفض
                        </Button>
                      </>
                    ) : null}
                    {w.status === "APPROVED" || w.status === "PENDING" ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        onClick={() => void reviewWithdrawal(w.id, "MARK_PAID")}
                      >
                        تسجيل دفع يدوي
                      </Button>
                    ) : null}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="rounded-2xl border border-border bg-card p-4">
        <h2 className="text-sm font-bold text-heading">سجل العمولات / المبيعات</h2>
        {commissions.length === 0 ? (
          <p className="mt-2 text-sm text-muted-foreground">لا عمولات.</p>
        ) : (
          <ul className="mt-3 divide-y divide-border/70">
            {commissions.map((c) => (
              <li
                key={c.id}
                className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm"
              >
                <div>
                  <p className="font-medium text-heading">
                    {c.course.title} · {c.commissionAmount} {c.currency}
                  </p>
                  <p className="text-[0.6875rem] text-muted-foreground">
                    محيل: {c.referrer.fullName} · مشترٍ: {c.buyer.fullName} ·{" "}
                    {c.status}
                    {c.suspiciousFlag ? " · مشبوه" : ""}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {c.status !== "REVERSED" && c.status !== "FROZEN" ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => void reverseCommission(c.id)}
                    >
                      عكس
                    </Button>
                  ) : null}
                  {c.status === "FROZEN" ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      onClick={() =>
                        void (async () => {
                          setNotice(null);
                          setError(null);
                          try {
                            await adminFetchJson(
                              `/super-admin/referrals/commissions/${c.id}/recovery`,
                              {
                                method: "POST",
                                headers: { "Content-Type": "application/json" },
                                body: JSON.stringify({
                                  recoveryNote:
                                    "تم توثيق استرداد/تسوية خارجية بعد تجميد العمولة المدفوعة.",
                                  recoveryReference: `recovery-${Date.now()}`,
                                }),
                              },
                            );
                            setNotice(
                              "تم تسجيل استرداد تدقيقي دون إعادة فتح السحب.",
                            );
                            await load();
                          } catch (e) {
                            setError(
                              e instanceof AdminApiError
                                ? e.message
                                : "فشل تسجيل الاسترداد.",
                            );
                          }
                        })()
                      }
                    >
                      تسجيل استرداد
                    </Button>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
