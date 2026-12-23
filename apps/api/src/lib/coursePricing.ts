import { Prisma, type Course } from "@prisma/client";
import {
  applyCourseDiscount,
  resolveCoursePricing,
  type CoursePricing,
} from "@studyhouse/shared";

import { AppError } from "./AppError.js";

/** Columns a Prisma `select` needs for `getCoursePricing`. */
export const coursePricingSelect = {
  pricingType: true,
  price: true,
  discountEnabled: true,
  discountPercent: true,
} as const;

export type CoursePricingFields = Pick<
  Course,
  keyof typeof coursePricingSelect
>;

/** Single source of truth for what a course costs right now. */
export function getCoursePricing(course: CoursePricingFields): CoursePricing {
  return resolveCoursePricing(course);
}

/** Amount due as a Decimal; null for free or unpriced courses. */
export function getAmountDue(course: CoursePricingFields): Prisma.Decimal | null {
  const { finalPriceAmount } = getCoursePricing(course);
  return finalPriceAmount === null ? null : new Prisma.Decimal(finalPriceAmount);
}

type DiscountPatch = {
  discountEnabled?: boolean;
  discountPercent?: number | null;
};

/**
 * Discount columns after a create/update. Omitted fields keep their stored value
 * so older clients never clear a discount by accident. Free courses never carry
 * an active discount; the percent is kept so it can be switched back on.
 */
export function resolveNextDiscount(
  existing: Pick<Course, "discountEnabled" | "discountPercent"> | null,
  patch: DiscountPatch,
  nextPrice: Prisma.Decimal | null,
): Pick<Course, "discountEnabled" | "discountPercent"> {
  const discountPercent =
    patch.discountPercent === undefined
      ? (existing?.discountPercent ?? null)
      : patch.discountPercent === null
        ? null
        : new Prisma.Decimal(String(patch.discountPercent));

  if (nextPrice === null) {
    if (patch.discountEnabled) {
      throw new AppError(
        "VALIDATION_ERROR",
        "لا يمكن تفعيل الخصم على كورس مجاني.",
        400,
      );
    }
    return { discountEnabled: false, discountPercent };
  }

  const discountEnabled =
    patch.discountEnabled ?? existing?.discountEnabled ?? false;
  if (discountEnabled) {
    if (discountPercent === null) {
      throw new AppError(
        "VALIDATION_ERROR",
        "أدخل نسبة الخصم قبل تفعيله.",
        400,
      );
    }
    if (!applyCourseDiscount(nextPrice, discountPercent)) {
      throw new AppError(
        "VALIDATION_ERROR",
        "نسبة الخصم غير صالحة: يجب أن يبقى السعر النهائي أكبر من صفر.",
        400,
      );
    }
  }
  return { discountEnabled, discountPercent };
}
