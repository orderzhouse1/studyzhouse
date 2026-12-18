import { Prisma } from "@prisma/client";

export const JOD_MINOR_PLACES = 3;
export const DEFAULT_COMPANY_SOURCED_OWNER_RATE = "0.300000";
export const DEFAULT_OWNER_SOURCED_OWNER_RATE = "0.500000";

export type AgreementLike = {
  id: string;
  courseId: string | null;
  effectiveFrom: Date;
  supersededAt: Date | null;
  companySourcedOwnerRate: Prisma.Decimal;
  ownerSourcedOwnerRate: Prisma.Decimal;
};

export function money(value: string | number | Prisma.Decimal): Prisma.Decimal {
  return value instanceof Prisma.Decimal ? value : new Prisma.Decimal(String(value));
}

export function assertOwnerRate(value: Prisma.Decimal): void {
  if (value.lt(0) || value.gt(1)) {
    throw new Error("RATE_OUT_OF_RANGE");
  }
}

/** JOD fils (3 decimal places), half-up. Company share is the remainder so the parts sum to revenue. */
export function splitRevenue(
  revenue: Prisma.Decimal,
  ownerRate: Prisma.Decimal,
): { ownerAmount: Prisma.Decimal; companyAmount: Prisma.Decimal; companyRate: Prisma.Decimal } {
  assertOwnerRate(ownerRate);
  const ownerAmount = revenue.mul(ownerRate).toDecimalPlaces(
    JOD_MINOR_PLACES,
    Prisma.Decimal.ROUND_HALF_UP,
  );
  const companyAmount = revenue.sub(ownerAmount);
  return {
    ownerAmount,
    companyAmount,
    companyRate: new Prisma.Decimal(1).sub(ownerRate),
  };
}

export function selectAgreement(
  rows: AgreementLike[],
  courseId: string,
  at: Date,
): AgreementLike | null {
  const active = rows.filter(
    (row) =>
      row.effectiveFrom.getTime() <= at.getTime() &&
      (row.supersededAt == null || row.supersededAt.getTime() > at.getTime()),
  );
  const specific = active
    .filter((row) => row.courseId === courseId)
    .sort((a, b) => b.effectiveFrom.getTime() - a.effectiveFrom.getTime());
  if (specific[0]) return specific[0];
  const defaults = active
    .filter((row) => row.courseId == null)
    .sort((a, b) => b.effectiveFrom.getTime() - a.effectiveFrom.getTime());
  return defaults[0] ?? null;
}

export function channelForNewSale(
  hasValidOwnerAttribution: boolean,
): "OWNER_SOURCED" | "COMPANY_SOURCED" {
  return hasValidOwnerAttribution ? "OWNER_SOURCED" : "COMPANY_SOURCED";
}

/** Historical sales without source evidence stay unknown. Never invent COMPANY_SOURCED. */
export function channelForHistoricalSale(): "UNKNOWN" {
  return "UNKNOWN";
}

export function rateForChannel(
  agreement: Pick<AgreementLike, "companySourcedOwnerRate" | "ownerSourcedOwnerRate">,
  channel: "OWNER_SOURCED" | "COMPANY_SOURCED",
): Prisma.Decimal {
  return channel === "OWNER_SOURCED"
    ? agreement.ownerSourcedOwnerRate
    : agreement.companySourcedOwnerRate;
}

export type SettlementTarget = {
  id: string;
  ownerAmount: Prisma.Decimal;
  settledAmount: Prisma.Decimal;
  createdAt: Date;
};

export function planSettlement(
  targets: SettlementTarget[],
  amount: Prisma.Decimal,
): Array<{ id: string; amount: Prisma.Decimal }> {
  if (amount.lte(0)) {
    throw new Error("SETTLEMENT_AMOUNT");
  }
  const ordered = [...targets].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  let left = amount;
  const lines: Array<{ id: string; amount: Prisma.Decimal }> = [];
  for (const target of ordered) {
    if (left.lte(0)) break;
    const open = target.ownerAmount.sub(target.settledAmount);
    if (open.lte(0)) continue;
    const take = Prisma.Decimal.min(open, left);
    lines.push({ id: target.id, amount: take });
    left = left.sub(take);
  }
  if (left.gt(0)) {
    throw new Error("SETTLEMENT_EXCEEDS_OUTSTANDING");
  }
  return lines;
}

export function netOutstanding(
  rows: Array<{ ownerAmount: Prisma.Decimal | null; settledAmount: Prisma.Decimal; counts: boolean }>,
): Prisma.Decimal {
  return rows.reduce((sum, row) => {
    if (!row.counts || row.ownerAmount == null) return sum;
    return sum.add(row.ownerAmount.sub(row.settledAmount));
  }, new Prisma.Decimal(0));
}
