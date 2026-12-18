import { studentFetchJson } from "@/lib/student-client-api";
import { AdminApiError, adminFetchJson } from "@/lib/courses-client-api";

type Envelope<T> = { success: true; data: T };

export type ReferralProgramPublic = {
  enabled: boolean;
  defaultCommissionRate: string;
  attributionWindowDays: number;
  holdingPeriodDays: number;
};

export type ReferralBalances = {
  currency: string;
  totalEarned: string;
  pending: string;
  available: string;
  paid: string;
  reversed: string;
  frozen?: string;
  successfulSales: number;
};

export type ReferralEligibleCourse = {
  courseId: string;
  title: string;
  slug: string;
  price: string;
  currency: string;
  commissionRate: string;
  expectedCommission: string;
};

export type ReferralCommissionItem = {
  id: string;
  course: { id: string; title: string; slug: string };
  status: string;
  baseAmount: string;
  rateApplied: string;
  commissionAmount: string;
  remainingAmount: string;
  currency: string;
  availableAt: string;
  createdAt: string;
  paidAt: string | null;
  reversedAt: string | null;
};

export type ReferralDashboard = {
  program: {
    enabled: boolean;
    defaultCommissionRate: string;
    holdingPeriodDays: number;
    minWithdrawalAmount: string;
  };
  balances: ReferralBalances;
  eligibleCourses: ReferralEligibleCourse[];
  commissions: ReferralCommissionItem[];
};

export type CourseReferralLink = {
  linkId: string;
  code: string;
  path: string;
  course: {
    id: string;
    title: string;
    slug: string;
    price: string;
    currency: string;
  };
  commissionRate: string;
  expectedCommission: string;
};

export async function fetchReferralProgram(): Promise<ReferralProgramPublic> {
  const res = await fetch("/api/v1/referrals/program", { credentials: "include" });
  if (!res.ok) throw new Error("تعذّر تحميل إعدادات الإحالات.");
  const json = (await res.json()) as Envelope<ReferralProgramPublic>;
  return json.data;
}

export async function trackReferralCode(
  code: string,
  visitorKey?: string,
): Promise<{ tracked: boolean; courseSlug?: string }> {
  const res = await fetch("/api/v1/referrals/track", {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code, visitorKey }),
  });
  if (!res.ok) return { tracked: false };
  const json = (await res.json()) as Envelope<{
    tracked: boolean;
    courseSlug?: string;
  }>;
  return json.data;
}

export async function fetchStudentReferralDashboard(): Promise<ReferralDashboard> {
  const json = await studentFetchJson<Envelope<ReferralDashboard>>(
    "/student/referrals/dashboard",
  );
  return json.data;
}

export async function fetchCourseReferralLink(
  courseId: string,
): Promise<CourseReferralLink> {
  const json = await studentFetchJson<Envelope<CourseReferralLink>>(
    `/student/referrals/courses/${encodeURIComponent(courseId)}/link`,
  );
  return json.data;
}

export async function submitReferralWithdrawal(body: {
  amount: string;
  payoutMethod?: string;
  payoutDetails?: string;
  studentNote?: string;
}): Promise<{ id: string; amount: string; status: string }> {
  const json = await studentFetchJson<
    Envelope<{ id: string; amount: string; status: string }>
  >("/student/referrals/withdrawals", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return json.data;
}

export async function bindReferralVisitor(visitorKey: string): Promise<void> {
  try {
    await studentFetchJson("/student/referrals/bind-visitor", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ visitorKey }),
    });
  } catch {
    // Non-blocking.
  }
}

export function absoluteReferralUrl(path: string): string {
  if (typeof window === "undefined") return path;
  return `${window.location.origin}${path}`;
}

export function formatReferralRate(rate: string): string {
  const n = Number(rate);
  if (!Number.isFinite(n)) return rate;
  return `${(n * 100).toFixed(n * 100 % 1 === 0 ? 0 : 1)}%`;
}

export function commissionStatusLabelAr(status: string): string {
  switch (status) {
    case "PENDING":
      return "معلقة";
    case "AVAILABLE":
      return "متاحة";
    case "PAID":
      return "مدفوعة";
    case "REVERSED":
      return "مسترجعة";
    case "FROZEN":
      return "مجمّدة";
    default:
      return status;
  }
}

export async function fetchAdminReferralDashboard(): Promise<unknown> {
  try {
    const json = await adminFetchJson<Envelope<unknown>>(
      "/super-admin/referrals/dashboard",
    );
    return json.data;
  } catch (e) {
    if (e instanceof AdminApiError) throw e;
    throw e;
  }
}

export const REFERRAL_VISITOR_KEY = "szh_ref_visitor";
export const REFERRAL_CODE_KEY = "szh_ref_code";

export function getOrCreateVisitorKey(): string {
  if (typeof window === "undefined") return "";
  let key = window.localStorage.getItem(REFERRAL_VISITOR_KEY);
  if (!key) {
    key = `v_${crypto.randomUUID().replace(/-/g, "")}`;
    window.localStorage.setItem(REFERRAL_VISITOR_KEY, key);
  }
  return key;
}

export function persistReferralCode(code: string): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(REFERRAL_CODE_KEY, code);
}

export function readPersistedReferralCode(): string | null {
  if (typeof window === "undefined") return null;
  return window.localStorage.getItem(REFERRAL_CODE_KEY);
}
