import { z } from "zod";

export const studentSavedCourseItemSchema = z.object({
  id: z.string(),
  courseId: z.string(),
  savedAt: z.string().datetime(),
  course: z.object({
    id: z.string(),
    title: z.string(),
    slug: z.string(),
    thumbnailUrl: z.string().nullable(),
    pricingType: z.enum(["FREE", "PAID"]),
    priceAmount: z.string().nullable(),
    originalPriceAmount: z.string().nullable(),
    hasDiscount: z.boolean(),
    discountPercent: z.number().nullable(),
    currency: z.string(),
    level: z.string(),
    category: z
      .object({
        id: z.string(),
        name: z.string(),
        slug: z.string(),
      })
      .nullable(),
    appleProductId: z.string().nullable().optional(),
    iosPurchasable: z.boolean().optional(),
  }),
  isEnrolled: z.boolean(),
  canLearn: z.boolean(),
  learnUrl: z.string().nullable(),
});

export const studentSavedCoursesResponseSchema = z.object({
  items: z.array(studentSavedCourseItemSchema),
});

export const studentSavedCourseIdsResponseSchema = z.object({
  courseIds: z.array(z.string()),
});

/** يطابق مسار POST/DELETE /student/courses/:courseId/save */
export const studentSavedCourseParamsSchema = z.object({
  courseId: z.string().cuid(),
});

export type StudentSavedCourseParams = z.infer<
  typeof studentSavedCourseParamsSchema
>;

export type StudentSavedCourseItem = z.infer<
  typeof studentSavedCourseItemSchema
>;
