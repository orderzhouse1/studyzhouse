/**
 * Course discount arithmetic, shared by the API (authoritative) and the admin
 * form (live preview) so both always show the same number.
 *
 * Works on integers (hundredths) to avoid floating-point drift. Amounts have two
 * decimals, like the Decimal(12,2) price column, and round half up.
 */

type Numeric = string | number | { toString(): string };

export type CoursePricingInput = {
  pricingType: "FREE" | "PAID";
  price: Numeric | null;
  discountEnabled: boolean;
  discountPercent: Numeric | null;
};

export type CoursePricing = {
  /** List price before any discount; null for free courses. */
  originalPriceAmount: string | null;
  /** The amount the student actually owes. */
  finalPriceAmount: string | null;
  hasDiscount: boolean;
  /** Active discount only; null when no discount applies. */
  discountPercent: number | null;
  discountAmount: string | null;
};

/** Non-negative decimal → integer hundredths, rounded half up; null if invalid. */
function toHundredths(value: Numeric | null): bigint | null {
  if (value === null) return null;
  const match = /^(\d+)(?:\.(\d*))?$/.exec(String(value).trim());
  if (!match) return null;
  const fraction = (match[2] ?? "").padEnd(3, "0");
  const base = BigInt(match[1]!) * BigInt(100) + BigInt(fraction.slice(0, 2));
  return fraction[2]! >= "5" ? base + BigInt(1) : base;
}

/** 3500 → "35", 1250 → "12.5" (same shape as Decimal#toString). */
function fromHundredths(value: bigint): string {
  const whole = value / BigInt(100);
  const fraction = String(value % BigInt(100)).padStart(2, "0").replace(/0+$/, "");
  return fraction ? `${whole}.${fraction}` : String(whole);
}

/**
 * Discounted price, or null when the inputs cannot produce a valid one: percent
 * outside (0, 100), missing price, or a result that rounds down to zero.
 */
export function applyCourseDiscount(
  price: Numeric | null,
  percent: Numeric | null,
): { finalPriceAmount: string; discountAmount: string } | null {
  const cents = toHundredths(price);
  const rate = toHundredths(percent);
  const full = BigInt(10000);
  if (cents === null || rate === null) return null;
  if (cents <= BigInt(0) || rate <= BigInt(0) || rate >= full) return null;
  const final = (cents * (full - rate) + full / BigInt(2)) / full;
  if (final <= BigInt(0)) return null;
  return {
    finalPriceAmount: fromHundredths(final),
    discountAmount: fromHundredths(cents - final),
  };
}

export function resolveCoursePricing(input: CoursePricingInput): CoursePricing {
  const cents = input.pricingType === "PAID" ? toHundredths(input.price) : null;
  const original = cents === null ? null : fromHundredths(cents);
  const discounted =
    original !== null && input.discountEnabled
      ? applyCourseDiscount(original, input.discountPercent)
      : null;
  return {
    originalPriceAmount: original,
    finalPriceAmount: discounted?.finalPriceAmount ?? original,
    hasDiscount: discounted !== null,
    discountPercent: discounted ? Number(input.discountPercent) : null,
    discountAmount: discounted?.discountAmount ?? null,
  };
}
