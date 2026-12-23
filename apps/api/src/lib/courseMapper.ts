import type { Category, Course } from "@prisma/client";
import { normalizeCourseThumbnailUrl } from "@studyhouse/shared";

import { getCoursePricing } from "./coursePricing.js";

type CourseWithCategory = Course & {
  category: Category | null;
};

export type PublicCourseDto = {
  id: string;
  title: string;
  slug: string;
  shortDescription: string | null;
  description: string;
  thumbnailUrl: string | null;
  pricingType: Course["pricingType"];
  /**
   * Amount due after any active discount. Mobile apps already in the stores show
   * and submit this field, so it must stay the price the student pays.
   */
  priceAmount: string | null;
  originalPriceAmount: string | null;
  finalPriceAmount: string | null;
  hasDiscount: boolean;
  /** Active discount only. */
  discountPercent: number | null;
  discountAmount: string | null;
  currency: string;
  level: Course["level"];
  estimatedDurationMinutes: number | null;
  publishedAt: string | null;
  category: null | { id: string; name: string; slug: string };
  lessonCount: number;
  averageRating: number | null;
  reviewCount: number;
  appleProductId: string | null;
  iosPurchasable: boolean;
};

/** In admin DTOs `priceAmount` is the editable list price, not the amount due. */
export type AdminCourseDto = PublicCourseDto & {
  discountEnabled: boolean;
  status: Course["status"];
  createdAt: string;
  updatedAt: string;
  createdById: string;
};

export function decimalToString(value: Course["price"]): string | null {
  if (value === null) return null;
  return value.toString();
}

export function mapCoursePublic(
  course: CourseWithCategory & { lessonCount?: number },
  rating?: { averageRating: number | null; reviewCount: number },
): PublicCourseDto {
  const pricing = getCoursePricing(course);
  return {
    id: course.id,
    title: course.title,
    slug: course.slug,
    shortDescription: course.subtitle,
    description: course.description,
    thumbnailUrl: normalizeCourseThumbnailUrl(course.coverImageUrl),
    pricingType: course.pricingType,
    priceAmount: pricing.finalPriceAmount,
    ...pricing,
    currency: course.currency,
    level: course.level,
    estimatedDurationMinutes: course.estimatedDurationMinutes ?? null,
    publishedAt: course.publishedAt?.toISOString() ?? null,
    category: course.category
      ? {
          id: course.category.id,
          name: course.category.name,
          slug: course.category.slug,
        }
      : null,
    lessonCount: course.lessonCount ?? 0,
    averageRating: rating?.averageRating ?? null,
    reviewCount: rating?.reviewCount ?? 0,
    appleProductId: course.appleProductId ?? null,
    iosPurchasable: course.iosPurchasable,
  };
}

export function mapCourseAdmin(
  course: CourseWithCategory & { lessonCount?: number },
): AdminCourseDto {
  return {
    ...mapCoursePublic(course),
    priceAmount: decimalToString(course.price),
    discountEnabled: course.discountEnabled,
    /** Stored percent, kept while the discount is switched off. */
    discountPercent:
      course.discountPercent === null ? null : Number(course.discountPercent),
    status: course.status,
    createdAt: course.createdAt.toISOString(),
    updatedAt: course.updatedAt.toISOString(),
    createdById: course.createdById,
  };
}
