export type SaleSource = "COMPANY_SOURCED" | "OWNER_SOURCED" | "UNKNOWN" | string;

export type SaleRow = {
  reference: string;
  occurredAt: string;
  courseId: string;
  courseTitle: string;
  paymentChannel: string;
  sourceChannel: SaleSource;
  attributionReason: string;
  paymentStatus: string;
  revenueAmount: string | null;
  ownerRate: string | null;
  ownerAmount: string | null;
  refundAmount: string | null;
  earningsBasis: string | null;
  proceedsVerified: boolean;
  historical: boolean;
};

export type SaleStatus = "refunded" | "estimated" | "unattributed" | "company" | "owner";

export type SaleFilters = {
  courseId: string;
  from: string;
  to: string;
  source: "" | "COMPANY_SOURCED" | "OWNER_SOURCED" | "UNKNOWN";
  status: "" | SaleStatus;
};

export function formatJod(amount: string | null | undefined): string {
  if (amount == null || amount === "") return "—";
  const value = Number(amount);
  if (!Number.isFinite(value)) return "—";
  return `${value.toFixed(3)} JOD`;
}

export function addJod(left: string, right: string): string {
  const sum = Math.round((Number(left) + Number(right)) * 1000);
  return (sum / 1000).toFixed(3);
}

export function formatRate(rate: string | null | undefined): string {
  if (rate == null || rate === "") return "—";
  const value = Number(rate);
  if (!Number.isFinite(value)) return "—";
  const percent = Math.round(value * 1000) / 10;
  return Number.isInteger(percent) ? `${percent}%` : `${percent.toFixed(1)}%`;
}

export function saleStatus(row: SaleRow): SaleStatus {
  if (row.paymentStatus === "REVERSED" || row.paymentStatus === "REVOKED" || row.refundAmount) return "refunded";
  if (!row.proceedsVerified && row.paymentChannel === "APPLE_IAP") return "estimated";
  if (row.historical || row.sourceChannel === "UNKNOWN" || row.ownerAmount == null) return "unattributed";
  if (row.sourceChannel === "OWNER_SOURCED") return "owner";
  return "company";
}

export const STATUS_LABEL: Record<SaleStatus, string> = {
  company: "من الشركة",
  owner: "من رابطك",
  unattributed: "غير موثّقة",
  estimated: "تقديرية",
  refunded: "مستردة",
};

export function historicalNotice(count: number): string | null {
  if (count <= 0) return null;
  if (count === 1) {
    return "لديك عملية بيع مؤكدة لم يُوثق مصدرها بعد، ولذلك لم تُحتسب ضمن مستحقاتك.";
  }
  return `لديك ${count} عمليات بيع مؤكدة لم يُوثق مصدرها بعد، ولذلك لم تُحتسب ضمن مستحقاتك.`;
}

export function presetBounds(preset: "7" | "30" | "year", now = new Date()): { from: string; to: string } {
  const to = isoDate(now);
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (preset === "year") start.setMonth(0, 1);
  else start.setDate(start.getDate() - (preset === "7" ? 6 : 29));
  return { from: isoDate(start), to };
}

export function filterSales(rows: SaleRow[], filters: SaleFilters): SaleRow[] {
  return rows.filter((row) => {
    if (filters.courseId && row.courseId !== filters.courseId) return false;
    if (filters.source && row.sourceChannel !== filters.source) return false;
    if (filters.status && saleStatus(row) !== filters.status) return false;
    const day = row.occurredAt.slice(0, 10);
    if (filters.from && day < filters.from) return false;
    if (filters.to && day > filters.to) return false;
    return true;
  });
}

function isoDate(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}
