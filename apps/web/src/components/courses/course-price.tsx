import { cn } from "@/lib/utils";

/** Price fields returned by the public, saved and recommendation APIs. */
export type CoursePriceFields = {
  pricingType: "FREE" | "PAID";
  /** Amount due, after any active discount. */
  priceAmount: string | null;
  currency: string;
  originalPriceAmount?: string | null;
  hasDiscount?: boolean;
  discountPercent?: number | null;
};

export function isDiscounted(course: CoursePriceFields): boolean {
  return Boolean(
    course.pricingType === "PAID" &&
      course.hasDiscount &&
      course.originalPriceAmount &&
      course.discountPercent,
  );
}

const SIZES = {
  xs: { final: "text-sm", original: "text-[0.625rem]", badge: "px-1.5 py-px text-[0.5625rem]" },
  sm: { final: "text-base sm:text-lg", original: "text-[0.6875rem] sm:text-xs", badge: "px-2 py-0.5 text-[0.625rem]" },
  lg: { final: "text-3xl sm:text-4xl", original: "text-base sm:text-lg", badge: "px-3 py-1 text-sm" },
} as const;

/**
 * Discounted price: struck original, «خصم N%» and the amount due in larger type.
 * Renders nothing without an active discount, so callers keep their usual price.
 */
export function DiscountedPrice({
  course,
  size = "sm",
  tone = "default",
  className,
}: {
  course: CoursePriceFields;
  size?: keyof typeof SIZES;
  /** `inherit` keeps the parent's text colour, for tinted or dark cards. */
  tone?: "default" | "inherit";
  className?: string;
}): React.ReactElement | null {
  if (!isDiscounted(course)) return null;
  const s = SIZES[size];
  const inherit = tone === "inherit";

  return (
    <span
      data-testid="discounted-price"
      className={cn(
        "inline-flex flex-wrap items-center gap-x-2 gap-y-1 leading-none",
        className,
      )}
    >
      <span className={cn("font-extrabold tabular-nums", s.final, !inherit && "text-primary")}>
        <span className="sr-only">السعر بعد الخصم: </span>
        <bdi dir="ltr" className="whitespace-nowrap">
          {course.priceAmount} {course.currency}
        </bdi>
      </span>
      <span
        className={cn(
          "font-medium tabular-nums",
          s.original,
          inherit ? "opacity-75" : "text-muted-foreground",
        )}
      >
        <span className="sr-only">السعر الأصلي: </span>
        <del className="decoration-[1.5px]">
          <bdi dir="ltr" className="whitespace-nowrap">
            {course.originalPriceAmount} {course.currency}
          </bdi>
        </del>
      </span>
      <span
        className={cn(
          "inline-flex items-center whitespace-nowrap rounded-full bg-red-600 font-bold leading-tight text-white shadow-sm",
          s.badge,
        )}
      >
        خصم&nbsp;<bdi dir="ltr">{course.discountPercent}%</bdi>
      </span>
    </span>
  );
}
