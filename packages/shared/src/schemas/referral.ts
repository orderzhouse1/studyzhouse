import { z } from "zod";

export const REFERRAL_FEATURE_SETTING_KEY = "referral_program" as const;

export const referralCommissionStatusSchema = z.enum([
  "PENDING",
  "AVAILABLE",
  "PAID",
  "REVERSED",
  "FROZEN",
]);

export const referralWithdrawalStatusSchema = z.enum([
  "PENDING",
  "APPROVED",
  "REJECTED",
  "PAID",
  "CANCELLED",
]);

export const referralTrackBodySchema = z.object({
  code: z.string().trim().min(8).max(64),
  visitorKey: z.string().trim().min(8).max(128).optional(),
});

export type ReferralTrackBody = z.infer<typeof referralTrackBodySchema>;

export const referralBindBodySchema = z.object({
  visitorKey: z.string().trim().min(8).max(128),
});

export type ReferralBindBody = z.infer<typeof referralBindBodySchema>;

export const referralWithdrawalCreateBodySchema = z.object({
  amount: z
    .string()
    .trim()
    .regex(/^\d+(\.\d{1,6})?$/, "مبلغ غير صالح."),
  payoutMethod: z.string().trim().min(2).max(80).optional(),
  payoutDetails: z.string().trim().min(2).max(500).optional(),
  studentNote: z.string().trim().max(1000).optional(),
});

export type ReferralWithdrawalCreateBody = z.infer<
  typeof referralWithdrawalCreateBodySchema
>;

export const adminReferralProgramPatchBodySchema = z
  .object({
    enabled: z.boolean().optional(),
    defaultCommissionRate: z.number().min(0).max(1).optional(),
    attributionWindowDays: z.number().int().min(1).max(365).optional(),
    holdingPeriodDays: z.number().int().min(14).max(365).optional(),
    minWithdrawalAmount: z.string().trim().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "أرسل حقلاً واحداً على الأقل.",
  });

export type AdminReferralProgramPatchBody = z.infer<
  typeof adminReferralProgramPatchBodySchema
>;

export const adminCourseReferralConfigBodySchema = z
  .object({
    isEligible: z.boolean(),
    commissionRate: z.number().min(0).max(1).nullable().optional(),
    /** Required when isEligible=true — approved margin ceiling for the course. */
    maxCommissionRate: z.number().min(0).max(1).nullable().optional(),
  })
  .superRefine((data, ctx) => {
    if (
      data.isEligible &&
      (data.maxCommissionRate == null || !(data.maxCommissionRate > 0))
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "سقف الهامش مطلوب لتفعيل أهلية الكورس.",
        path: ["maxCommissionRate"],
      });
    }
  });

export type AdminCourseReferralConfigBody = z.infer<
  typeof adminCourseReferralConfigBodySchema
>;

export const adminReferralWithdrawalReviewBodySchema = z.object({
  action: z.enum(["APPROVE", "REJECT", "MARK_PAID"]),
  adminNote: z.string().trim().max(2000).optional(),
  rejectionReason: z.string().trim().max(1000).optional(),
  payoutReference: z.string().trim().max(200).optional(),
});

export type AdminReferralWithdrawalReviewBody = z.infer<
  typeof adminReferralWithdrawalReviewBodySchema
>;

export const adminReferralCommissionReverseBodySchema = z.object({
  reason: z.string().trim().min(3).max(1000),
  /**
   * Optional partial reverse amount (string decimal). Omit to reverse remaining fully.
   */
  amount: z
    .string()
    .trim()
    .regex(/^\d+(\.\d{1,6})?$/)
    .optional(),
});

export type AdminReferralCommissionReverseBody = z.infer<
  typeof adminReferralCommissionReverseBodySchema
>;

export const adminReferralCommissionRecoveryBodySchema = z.object({
  recoveryNote: z.string().trim().min(3).max(2000),
  recoveryReference: z.string().trim().max(200).optional(),
});

export type AdminReferralCommissionRecoveryBody = z.infer<
  typeof adminReferralCommissionRecoveryBodySchema
>;

export const referralCourseIdParamsSchema = z.object({
  courseId: z.string().cuid(),
});

export const referralCodeParamsSchema = z.object({
  code: z.string().trim().min(8).max(64),
});

export const referralWithdrawalIdParamsSchema = z.object({
  withdrawalId: z.string().cuid(),
});

export const referralCommissionIdParamsSchema = z.object({
  commissionId: z.string().cuid(),
});
