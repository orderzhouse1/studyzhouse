import { Prisma } from "@prisma/client";
import {
  applyCourseDiscount,
  courseUpdateBodySchema,
  resolveCoursePricing,
} from "@studyhouse/shared";
import { describe, expect, it } from "vitest";

import { getAmountDue, resolveNextDiscount } from "./coursePricing.js";

const dec = (v: string) => new Prisma.Decimal(v);

describe("applyCourseDiscount", () => {
  it.each([
    ["70", "50", "35", "35"],
    ["70.00", 50, "35", "35"],
    ["25", "12.5", "21.88", "3.12"],
    ["9.99", "33", "6.69", "3.3"],
    ["0.03", "50", "0.02", "0.01"],
    ["9999999999.99", "0.01", "9998999999.99", "1000000"],
  ])("%s at %s%% → %s", (price, percent, final, saved) => {
    expect(applyCourseDiscount(price, percent)).toEqual({
      finalPriceAmount: final,
      discountAmount: saved,
    });
  });

  it("matches Decimal half-up rounding and never leaves the valid range", () => {
    for (let cents = 1; cents < 20_000; cents += 137) {
      for (let percent = 1; percent < 100; percent += 7) {
        const price = dec(String(cents)).div(100);
        const expected = price
          .mul(100 - percent)
          .div(100)
          .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
        const actual = applyCourseDiscount(price, percent);
        if (expected.isZero()) {
          expect(actual).toBeNull();
          continue;
        }
        expect(actual?.finalPriceAmount).toBe(expected.toString());
        expect(
          dec(actual!.finalPriceAmount).add(actual!.discountAmount).equals(price),
        ).toBe(true);
      }
    }
  });

  it.each([0, 100, 150, -5, "abc", null])("rejects percent %s", (percent) => {
    expect(applyCourseDiscount("70", percent)).toBeNull();
  });

  it("rejects results that round to zero and unusable prices", () => {
    expect(applyCourseDiscount("0.01", 99)).toBeNull();
    expect(applyCourseDiscount("0", 50)).toBeNull();
    expect(applyCourseDiscount("-70", 50)).toBeNull();
    expect(applyCourseDiscount(null, 50)).toBeNull();
  });
});

describe("course pricing rules", () => {
  it("ignores a stored percent while the discount is off, and on free courses", () => {
    const base = { price: dec("70"), discountPercent: dec("50") };
    expect(
      resolveCoursePricing({ ...base, pricingType: "PAID", discountEnabled: false }),
    ).toEqual({
      originalPriceAmount: "70",
      finalPriceAmount: "70",
      hasDiscount: false,
      discountPercent: null,
      discountAmount: null,
    });
    expect(
      getAmountDue({ ...base, pricingType: "FREE", discountEnabled: true }),
    ).toBeNull();
  });

  it("keeps stored values when a client omits the discount fields", () => {
    const existing = { discountEnabled: true, discountPercent: dec("50") };
    expect(resolveNextDiscount(existing, {}, dec("70"))).toEqual(existing);
  });

  it("switches the discount off when a course becomes free", () => {
    const existing = { discountEnabled: true, discountPercent: dec("50") };
    expect(resolveNextDiscount(existing, {}, null)).toEqual({
      discountEnabled: false,
      discountPercent: dec("50"),
    });
    expect(() =>
      resolveNextDiscount(existing, { discountEnabled: true }, null),
    ).toThrow();
  });

  it("refuses to enable without a usable percent", () => {
    expect(() =>
      resolveNextDiscount(null, { discountEnabled: true }, dec("70")),
    ).toThrow();
    expect(() =>
      resolveNextDiscount(
        null,
        { discountEnabled: true, discountPercent: 99 },
        dec("0.01"),
      ),
    ).toThrow();
  });

  it("validates the request body", () => {
    const ok = (discountPercent: unknown) =>
      courseUpdateBodySchema.safeParse({ discountPercent }).success;
    expect([1, 12.5, 99.99, "50", null, undefined].map(ok)).toEqual(
      Array(6).fill(true),
    );
    expect([0, -1, 100, 101, 12.345, "x", ""].map(ok)).toEqual(
      Array(7).fill(false),
    );
    expect(courseUpdateBodySchema.parse({ discountPercent: null })).toEqual({
      discountPercent: null,
    });
  });
});
