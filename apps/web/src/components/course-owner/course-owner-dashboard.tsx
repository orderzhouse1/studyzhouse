"use client";

import {
  BadgeCheck,
  BookOpen,
  CircleHelp,
  Clock3,
  Copy,
  GraduationCap,
  Link2,
  RefreshCw,
  Share2,
  Wallet,
} from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";

import {
  addJod,
  filterSales,
  formatJod,
  formatRate,
  historicalNotice,
  presetBounds,
  saleStatus,
  STATUS_LABEL,
  type SaleFilters,
  type SaleRow,
  type SaleStatus,
} from "@/lib/course-owner-dashboard-ui";

type Summary = {
  courses: number;
  confirmedSales: number;
  companySourcedSales: number;
  ownerSourcedSales: number;
  unattributedSales: number;
  totalEarned: string;
  heldEarnings: string;
  settledEarnings: string;
  outstandingEarnings: string;
  currency: string;
};

type CourseRow = {
  courseId: string;
  title: string;
  confirmedSales: number;
  companySourcedSales: number;
  ownerSourcedSales: number;
  unattributedSales: number;
  companySourcedOwnerRate: string | null;
  ownerSourcedOwnerRate: string | null;
  companyShareCompanySourced: string | null;
  companyShareOwnerSourced: string | null;
  ownerEarnings: string;
};

type DashboardData = {
  summary: Summary;
  courses: CourseRow[];
  links: Array<{ courseId: string; courseTitle: string; url: string }>;
  transactions: SaleRow[];
};

const PAGE_SIZE = 8;
const EMPTY_FILTERS: SaleFilters = { courseId: "", from: "", to: "", source: "", status: "" };

const REASON: Record<string, string> = {
  owner_referral_link: "عبر رابط المالك",
  no_valid_owner_referral: "بلا رابط مالك صالح",
  historical_unverified: "بيع سابق بلا مصدر موثّق",
  admin_correction: "تصحيح إداري",
  admin_reconciliation: "توثيق إداري",
  refund: "استرداد",
};

export function CourseOwnerDashboard(): React.ReactElement {
  const [data, setData] = useState<DashboardData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);
  const [filters, setFilters] = useState<SaleFilters>(EMPTY_FILTERS);
  const [page, setPage] = useState(1);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [openSale, setOpenSale] = useState<string | null>(null);
  const [helpOpen, setHelpOpen] = useState(false);

  const load = useCallback(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    void fetch("/api/v1/course-owner/dashboard", { credentials: "include" })
      .then(async (res) => {
        const json = (await res.json()) as { data?: DashboardData; error?: { message?: string } };
        if (!res.ok || !json.data) throw new Error(json.error?.message ?? "تعذّر تحميل اللوحة.");
        if (!cancelled) setData(json.data);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "تعذّر تحميل اللوحة.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => load(), [load, attempt]);

  const filtered = useMemo(
    () => filterSales(data?.transactions ?? [], filters),
    [data, filters],
  );
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const visible = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const recognized = data ? addJod(data.summary.outstandingEarnings, data.summary.settledEarnings) : "0.000";
  const notice = historicalNotice(data?.summary.unattributedSales ?? 0);

  function updateFilters(next: Partial<SaleFilters>): void {
    setFilters((current) => ({ ...current, ...next }));
    setPage(1);
  }

  async function copyLink(courseId: string, url: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      const field = document.createElement("textarea");
      field.value = url;
      field.setAttribute("readonly", "true");
      document.body.appendChild(field);
      field.select();
      document.execCommand("copy");
      field.remove();
    }
    setCopiedId(courseId);
    window.setTimeout(() => setCopiedId((current) => (current === courseId ? null : current)), 2000);
  }

  async function shareLink(title: string, url: string, courseId: string): Promise<void> {
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({ title, text: title, url });
        return;
      } catch {
        return;
      }
    }
    await copyLink(courseId, url);
  }

  return (
    <div dir="rtl" className="min-h-screen bg-background px-4 py-6 text-base md:px-8">
      <div className="mx-auto max-w-6xl space-y-6">
        <header className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <h1 className="text-3xl font-bold text-heading">لوحة صاحب الدورة</h1>
            <p className="text-muted-foreground">تابع مبيعات دوراتك وأرباحك بكل وضوح</p>
          </div>
          <Link href="/student" className="inline-flex items-center gap-2 rounded-xl border border-border bg-card px-4 py-2 text-sm font-semibold text-heading">
            <GraduationCap className="size-4" aria-hidden="true" />
            حسابي كطالب
          </Link>
        </header>

        {error ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-destructive/30 bg-destructive/5 p-4" role="alert">
            <p>{error}</p>
            <button type="button" className="inline-flex items-center gap-2 rounded-xl border border-border bg-card px-3 py-2 text-sm font-semibold" onClick={() => setAttempt((value) => value + 1)}>
              <RefreshCw className="size-4" aria-hidden="true" />
              إعادة المحاولة
            </button>
          </div>
        ) : null}

        {loading && !data ? <DashboardSkeleton /> : null}

        {data ? (
          <>
            <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <Kpi icon={BadgeCheck} label="المبيعات المؤكدة" value={String(data.summary.confirmedSales)} hint="عمليات دفع معتمدة فقط" />
              <Kpi icon={Wallet} label="أرباحي المحتسبة" value={formatJod(recognized)} hint="المبالغ المثبتة. تقديرات Apple غير داخلة." />
              <Kpi icon={Clock3} label="معلّقة أو تقديرية" value={formatJod(data.summary.heldEarnings)} hint="لا تُعد دخلًا مستحقًا نهائيًا" />
              <Kpi icon={BadgeCheck} label="تم تسويتها" value={formatJod(data.summary.settledEarnings)} hint="تسجيل محاسبي فقط، بلا تحويل أموال" />
            </section>

            <section className="grid grid-cols-2 gap-2 lg:grid-cols-4">
              <Secondary label="دوراتي" value={String(data.summary.courses)} />
              <Secondary label="من الشركة" value={String(data.summary.companySourcedSales)} />
              <Secondary label="من رابطك" value={String(data.summary.ownerSourcedSales)} />
              <Secondary label="سابقة بلا مصدر" value={String(data.summary.unattributedSales)} />
            </section>

            <div>
              <button type="button" className="inline-flex items-center gap-2 text-sm font-semibold text-primary" aria-expanded={helpOpen} onClick={() => setHelpOpen((open) => !open)}>
                <CircleHelp className="size-4" aria-hidden="true" />
                ماذا تعني هذه الأرقام؟
              </button>
              {helpOpen ? (
                <ul className="mt-2 space-y-1 rounded-2xl border border-border bg-card p-4 text-sm text-muted-foreground">
                  <li>المبيعات المؤكدة تشمل كل عملية دفع معتمدة، حتى لو لم يُعرف مصدر العميل.</li>
                  <li>أرباحك المحتسبة هي حصتك المثبتة من مبيعات موثّقة، سواء بقيت مستحقة أو سُجّلت كمسددة.</li>
                  <li>المبالغ التقديرية لمشتريات Apple ليست صافيًا نهائيًا ولا تُعرض كدخل مستحق.</li>
                  <li>التسوية تسجيل محاسبي ولا تنقل الأموال من المنصة.</li>
                </ul>
              ) : null}
            </div>

            {notice ? <p className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm leading-7 text-amber-950">{notice}</p> : null}

            <section className="space-y-3">
              <h2 className="text-xl font-bold text-heading">دوراتي</h2>
              {data.courses.length === 0 ? (
                <p className="rounded-2xl border border-dashed border-border p-6 text-muted-foreground">لا توجد دورات مرتبطة بحسابك بعد. تظهر هنا بعد أن يربطها مدير المنصة.</p>
              ) : (
                <div className="grid gap-4 lg:grid-cols-2">
                  {data.courses.map((course) => {
                    const link = data.links.find((item) => item.courseId === course.courseId);
                    return (
                      <article key={course.courseId} className="space-y-4 rounded-2xl border border-border bg-card p-4">
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <h3 className="text-lg font-bold text-heading">{course.title}</h3>
                            <p className="mt-1 text-sm text-muted-foreground">مرتبطة بحسابك</p>
                          </div>
                          <BookOpen className="size-5 text-primary" aria-hidden="true" />
                        </div>
                        <dl className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
                          <Count label="مؤكدة" value={course.confirmedSales} />
                          <Count label="من الشركة" value={course.companySourcedSales} />
                          <Count label="من رابطك" value={course.ownerSourcedSales} />
                          <Count label="بلا مصدر" value={course.unattributedSales} />
                        </dl>
                        <div className="grid gap-2 text-sm sm:grid-cols-2">
                          <p className="rounded-xl bg-muted/50 p-3">
                            <span className="block font-semibold">عميل من الشركة</span>
                            حصتك {formatRate(course.companySourcedOwnerRate)} — حصة المنصة {formatRate(course.companyShareCompanySourced)}
                          </p>
                          <p className="rounded-xl bg-muted/50 p-3">
                            <span className="block font-semibold">عميل من رابطك</span>
                            حصتك {formatRate(course.ownerSourcedOwnerRate)} — حصة المنصة {formatRate(course.companyShareOwnerSourced)}
                          </p>
                        </div>
                        <p className="text-sm font-semibold">أرباح محتسبة: <span dir="ltr" className="tabular-nums">{formatJod(course.ownerEarnings)}</span></p>
                        {link?.url ? (
                          <div className="flex flex-wrap gap-2">
                            <button type="button" className="inline-flex items-center gap-2 rounded-xl bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground" onClick={() => void copyLink(course.courseId, link.url)}>
                              <Copy className="size-4" aria-hidden="true" />
                              {copiedId === course.courseId ? "تم نسخ الرابط" : "نسخ رابط الدورة"}
                            </button>
                            <button type="button" className="inline-flex items-center gap-2 rounded-xl border border-border px-3 py-2 text-sm font-semibold" onClick={() => void shareLink(course.title, link.url, course.courseId)}>
                              <Share2 className="size-4" aria-hidden="true" />
                              مشاركة الرابط
                            </button>
                          </div>
                        ) : (
                          <p className="inline-flex items-center gap-2 text-sm text-muted-foreground"><Link2 className="size-4" aria-hidden="true" />لا يوجد رابط مشاركة نشط لهذه الدورة.</p>
                        )}
                      </article>
                    );
                  })}
                </div>
              )}
            </section>

            <section className="space-y-3">
              <h2 className="text-xl font-bold text-heading">سجل المبيعات</h2>
              <div className="flex flex-wrap gap-2">
                <Preset label="آخر 7 أيام" onClick={() => updateFilters(presetBounds("7"))} />
                <Preset label="آخر 30 يومًا" onClick={() => updateFilters(presetBounds("30"))} />
                <Preset label="هذه السنة" onClick={() => updateFilters(presetBounds("year"))} />
                <Preset label="كل الفترات" onClick={() => updateFilters({ from: "", to: "" })} />
              </div>
              <div className="grid gap-3 rounded-2xl border border-border bg-card p-3 sm:grid-cols-2 lg:grid-cols-4">
                <Field label="الدورة" id="sale-course">
                  <select id="sale-course" className="w-full rounded-xl border border-border bg-background px-3 py-2" value={filters.courseId} onChange={(event) => updateFilters({ courseId: event.target.value })}>
                    <option value="">كل الدورات</option>
                    {data.courses.map((course) => <option key={course.courseId} value={course.courseId}>{course.title}</option>)}
                  </select>
                </Field>
                <Field label="من تاريخ" id="sale-from">
                  <input id="sale-from" type="date" lang="ar" className="w-full rounded-xl border border-border bg-background px-3 py-2" value={filters.from} onChange={(event) => updateFilters({ from: event.target.value })} />
                </Field>
                <Field label="إلى تاريخ" id="sale-to">
                  <input id="sale-to" type="date" lang="ar" className="w-full rounded-xl border border-border bg-background px-3 py-2" value={filters.to} onChange={(event) => updateFilters({ to: event.target.value })} />
                </Field>
                <Field label="المصدر" id="sale-source">
                  <select id="sale-source" className="w-full rounded-xl border border-border bg-background px-3 py-2" value={filters.source} onChange={(event) => updateFilters({ source: event.target.value as SaleFilters["source"] })}>
                    <option value="">كل المصادر</option>
                    <option value="COMPANY_SOURCED">من الشركة</option>
                    <option value="OWNER_SOURCED">من رابطك</option>
                    <option value="UNKNOWN">غير موثّق</option>
                  </select>
                </Field>
                <Field label="الحالة المالية" id="sale-status">
                  <select id="sale-status" className="w-full rounded-xl border border-border bg-background px-3 py-2" value={filters.status} onChange={(event) => updateFilters({ status: event.target.value as SaleFilters["status"] })}>
                    <option value="">كل الحالات</option>
                    {(Object.keys(STATUS_LABEL) as SaleStatus[]).map((status) => <option key={status} value={status}>{STATUS_LABEL[status]}</option>)}
                  </select>
                </Field>
              </div>

              {visible.length === 0 ? (
                <p className="rounded-2xl border border-dashed border-border p-6 text-muted-foreground">لا توجد مبيعات خلال الفترة المحددة.</p>
              ) : (
                <>
                  <div className="hidden overflow-hidden rounded-2xl border border-border bg-card md:block">
                    <table className="w-full text-sm">
                      <thead className="bg-muted/50 text-muted-foreground">
                        <tr>
                          {["التاريخ", "الدورة", "المصدر", "قيمة البيع", "نسبتي", "حصتي", "الحالة"].map((heading) => (
                            <th key={heading} className="p-3 text-start font-semibold">{heading}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {visible.map((row) => (
                          <SaleTableRow key={row.reference} row={row} open={openSale === row.reference} onToggle={() => setOpenSale((current) => current === row.reference ? null : row.reference)} />
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <ul className="space-y-3 md:hidden">
                    {visible.map((row) => (
                      <li key={row.reference} className="space-y-2 rounded-2xl border border-border bg-card p-4">
                        <div className="flex items-start justify-between gap-2">
                          <p className="font-bold">{row.courseTitle}</p>
                          <StatusBadge status={saleStatus(row)} />
                        </div>
                        <p className="text-sm text-muted-foreground">{row.occurredAt.slice(0, 10)} · {channelLabel(row.paymentChannel)}</p>
                        <p className="text-sm">قيمة البيع <span dir="ltr" className="tabular-nums">{formatJod(row.revenueAmount)}</span></p>
                        <p className="text-sm">نسبتي {formatRate(row.ownerRate)} · حصتي <span dir="ltr" className="tabular-nums">{row.ownerAmount == null ? "غير محتسبة" : formatJod(row.ownerAmount)}</span></p>
                        <SaleDetail row={row} />
                      </li>
                    ))}
                  </ul>
                  {pages > 1 ? (
                    <div className="flex items-center justify-between text-sm">
                      <button type="button" className="rounded-xl border border-border px-3 py-2 disabled:opacity-40" disabled={page === 1} onClick={() => setPage((value) => value - 1)}>السابق</button>
                      <span>{page} / {pages}</span>
                      <button type="button" className="rounded-xl border border-border px-3 py-2 disabled:opacity-40" disabled={page === pages} onClick={() => setPage((value) => value + 1)}>التالي</button>
                    </div>
                  ) : null}
                </>
              )}
            </section>
          </>
        ) : null}
      </div>
    </div>
  );
}

function Kpi({ icon: Icon, label, value, hint }: { icon: typeof Wallet; label: string; value: string; hint: string }): React.ReactElement {
  return (
    <article className="rounded-2xl border border-border bg-card p-4">
      <div className="flex items-center justify-between gap-2 text-muted-foreground">
        <p className="text-sm font-semibold">{label}</p>
        <Icon className="size-5 text-primary" aria-hidden="true" />
      </div>
      <p dir="ltr" className="mt-3 text-end text-2xl font-bold tabular-nums text-heading">{value}</p>
      <p className="mt-1 text-xs text-muted-foreground">{hint}</p>
    </article>
  );
}

function Secondary({ label, value }: { label: string; value: string }): React.ReactElement {
  return (
    <p className="rounded-xl border border-border bg-card px-3 py-2 text-sm">
      <span className="text-muted-foreground">{label}</span>
      <span className="ms-2 font-bold tabular-nums text-heading">{value}</span>
    </p>
  );
}

function Count({ label, value }: { label: string; value: number }): React.ReactElement {
  return (
    <div className="rounded-xl border border-border px-2 py-2">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="font-bold tabular-nums text-heading">{value}</dd>
    </div>
  );
}

function Field({ id, label, children }: { id: string; label: string; children: React.ReactElement }): React.ReactElement {
  return (
    <label className="text-sm font-medium" htmlFor={id}>
      {label}
      <span className="mt-1 block">{children}</span>
    </label>
  );
}

function Preset({ label, onClick }: { label: string; onClick: () => void }): React.ReactElement {
  return <button type="button" className="rounded-full border border-border bg-card px-3 py-1.5 text-sm font-semibold" onClick={onClick}>{label}</button>;
}

function StatusBadge({ status }: { status: SaleStatus }): React.ReactElement {
  const tone = status === "refunded" ? "bg-destructive/10 text-destructive" : status === "estimated" || status === "unattributed" ? "bg-amber-100 text-amber-900" : "bg-primary/10 text-primary";
  return <span className={`rounded-full px-2 py-1 text-xs font-bold ${tone}`}>{STATUS_LABEL[status]}</span>;
}

function SaleTableRow({ row, open, onToggle }: { row: SaleRow; open: boolean; onToggle: () => void }): React.ReactElement {
  return (
    <>
      <tr className="border-t border-border">
        <td className="p-3 tabular-nums">{row.occurredAt.slice(0, 10)}</td>
        <td className="p-3 font-semibold">{row.courseTitle}</td>
        <td className="p-3">{channelLabel(row.paymentChannel)}</td>
        <td className="p-3 tabular-nums" dir="ltr">{formatJod(row.revenueAmount)}</td>
        <td className="p-3">{formatRate(row.ownerRate)}</td>
        <td className="p-3 tabular-nums" dir="ltr">{row.ownerAmount == null ? "غير محتسبة" : formatJod(row.ownerAmount)}</td>
        <td className="p-3">
          <button type="button" className="inline-flex items-center gap-2" aria-expanded={open} onClick={onToggle}>
            <StatusBadge status={saleStatus(row)} />
          </button>
        </td>
      </tr>
      {open ? (
        <tr className="border-t border-border bg-muted/30">
          <td className="p-3 text-sm text-muted-foreground" colSpan={7}><SaleDetail row={row} /></td>
        </tr>
      ) : null}
    </>
  );
}

function SaleDetail({ row }: { row: SaleRow }): React.ReactElement {
  return (
    <p className="text-sm text-muted-foreground">
      {REASON[row.attributionReason] ?? "تفاصيل المصدر غير متاحة"}
      {row.refundAmount ? ` · استرداد ${formatJod(row.refundAmount)}` : ""}
      {!row.proceedsVerified && row.paymentChannel === "APPLE_IAP" ? " · مبلغ Apple تقديري وليس مستحقًا نهائيًا" : ""}
      {row.ownerAmount == null ? " · لم تُحتسب حصة لأن المصدر غير موثّق" : ""}
    </p>
  );
}

function channelLabel(channel: string): string {
  if (channel === "CLIQ") return "كليك";
  if (channel === "APPLE_IAP") return "Apple";
  return channel;
}

function DashboardSkeleton(): React.ReactElement {
  return (
    <div className="space-y-3" aria-busy="true" aria-label="جارٍ تحميل اللوحة">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }, (_, index) => <div key={index} className="h-28 animate-pulse rounded-2xl bg-muted" />)}
      </div>
      <div className="h-40 animate-pulse rounded-2xl bg-muted" />
    </div>
  );
}
