import Link from "next/link";
import { normalizeCourseThumbnailUrl } from "@studyhouse/shared";

import {
  DiscountedPrice,
  isDiscounted,
} from "@/components/courses/course-price";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

export type CourseCardCourse = {
  id: string;
  title: string;
  slug: string;
  shortDescription: string | null;
  thumbnailUrl: string | null;
  pricingType: "FREE" | "PAID";
  priceAmount: string | null;
  originalPriceAmount?: string | null;
  hasDiscount?: boolean;
  discountPercent?: number | null;
  currency: string;
  estimatedDurationMinutes: number | null;
  category: null | { id: string; name: string; slug: string };
  lessonCount: number;
  publishedAt?: string | null;
  averageRating?: number | null;
  reviewCount?: number;
};

export function CourseCard({
  course,
  className,
}: {
  course: CourseCardCourse;
  className?: string;
}): React.ReactElement {
  const priceLabel =
    course.pricingType === "FREE"
      ? "مجاني"
      : `${course.priceAmount ?? "—"} ${course.currency}`;
  const thumbnailSrc = normalizeCourseThumbnailUrl(course.thumbnailUrl);

  return (
    <Link
      href={`/courses/${course.slug}`}
      className={cn(
        "group relative overflow-hidden rounded-3xl border border-border/80 bg-card shadow-card transition-all hover:-translate-y-0.5 hover:shadow-float",
        className,
      )}
    >
      <div className="relative aspect-[16/10] w-full overflow-hidden bg-muted/40">
        {thumbnailSrc ? (
          <img
            src={thumbnailSrc}
            alt=""
            className="absolute inset-0 h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
          />
        ) : (
          <div className="absolute inset-0 bg-gradient-to-br from-primary/15 via-card to-accent/25" />
        )}
        <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/35 to-transparent p-4 pt-16">
          <div className="flex flex-wrap items-center gap-2">
            {isDiscounted(course) ? (
              <DiscountedPrice
                course={course}
                className="rounded-full bg-white/95 px-2.5 py-1"
              />
            ) : (
              <Badge
                variant={course.pricingType === "FREE" ? "free" : "paid"}
                className="backdrop-blur"
              >
                {priceLabel}
              </Badge>
            )}
            {course.category ? (
              <Badge
                variant="outline"
                className="border-white/40 bg-white/70 text-foreground backdrop-blur"
              >
                {course.category.name}
              </Badge>
            ) : null}
          </div>
        </div>
      </div>

      <div className="space-y-1.5 p-4 md:p-5">
        <h3 className="text-base font-semibold leading-snug tracking-tight text-heading">
          {course.title}
        </h3>
        {course.shortDescription ? (
          <p className="line-clamp-2 text-sm leading-relaxed text-muted-foreground">
            {course.shortDescription}
          </p>
        ) : (
          <p className="text-sm text-muted-foreground">بدون وصف قصير بعد.</p>
        )}
        <div className="flex items-center justify-between pt-2 text-xs text-muted-foreground">
          <span>{course.lessonCount} درسًا</span>
          {course.estimatedDurationMinutes ? (
            <span>≈ {course.estimatedDurationMinutes} دقيقة</span>
          ) : (
            <span>مدة غير محددة</span>
          )}
        </div>
      </div>
    </Link>
  );
}
