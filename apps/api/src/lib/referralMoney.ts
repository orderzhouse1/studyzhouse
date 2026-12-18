import { Prisma } from "@prisma/client";

/**
 * Precise money helpers for referral commissions.
 * Always use Prisma.Decimal — never JS number arithmetic for financial amounts.
 */

export type MoneyDecimal = Prisma.Decimal;

export function money(value: string | number | Prisma.Decimal): Prisma.Decimal {
  return value instanceof Prisma.Decimal
    ? value
    : new Prisma.Decimal(String(value));
}

export function moneyZero(): Prisma.Decimal {
  return new Prisma.Decimal(0);
}

/** Multiply base * rate with Decimal precision. */
export function computeCommissionAmount(
  baseAmount: string | number | Prisma.Decimal,
  rate: string | number | Prisma.Decimal,
): Prisma.Decimal {
  return money(baseAmount).mul(money(rate));
}

/** Round for display/storage consistency (6 fractional digits max in ledger). */
export function moneyToFixed(value: Prisma.Decimal, places = 6): string {
  return value.toFixed(places);
}

export function moneyToPlain(value: Prisma.Decimal): string {
  return value.toFixed();
}

export function moneyCmp(
  a: string | number | Prisma.Decimal,
  b: string | number | Prisma.Decimal,
): number {
  return money(a).comparedTo(money(b));
}

export function moneyAdd(
  a: string | number | Prisma.Decimal,
  b: string | number | Prisma.Decimal,
): Prisma.Decimal {
  return money(a).add(money(b));
}

export function moneySub(
  a: string | number | Prisma.Decimal,
  b: string | number | Prisma.Decimal,
): Prisma.Decimal {
  return money(a).sub(money(b));
}

export function moneyMin(
  a: string | number | Prisma.Decimal,
  b: string | number | Prisma.Decimal,
): Prisma.Decimal {
  return moneyCmp(a, b) <= 0 ? money(a) : money(b);
}

export function isPositiveMoney(value: string | number | Prisma.Decimal): boolean {
  return moneyCmp(value, 0) > 0;
}
