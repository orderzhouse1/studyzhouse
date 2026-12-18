import { z } from "zod";

const rateSchema = z
  .string()
  .trim()
  .regex(/^(0|1|0?\.\d{1,6}|1\.0{1,6})$/, "النسبة يجب أن تكون بين 0 و 1.")
  .refine((value) => {
    const n = Number(value);
    return n >= 0 && n <= 1;
  }, "النسبة يجب أن تكون بين 0% و 100%.");

const reasonSchema = z.string().trim().min(3, "سبب التغيير قصير جدًا.").max(500);
const evidenceSchema = z.string().trim().min(3, "يلزم توثيق الدليل.").max(2000);

export const courseOwnerPromoteBodySchema = z
  .object({
    userId: z.string().cuid(),
    reason: reasonSchema,
  })
  .strict();

export const courseOwnerUserParamsSchema = z.object({
  userId: z.string().cuid(),
}).strict();

export const courseOwnerStatusBodySchema = z
  .object({
    reason: reasonSchema,
  })
  .strict();

export const courseOwnerAssignBodySchema = z
  .object({
    courseId: z.string().cuid(),
    reason: reasonSchema,
  })
  .strict();

export const courseOwnerAssignmentParamsSchema = z
  .object({
    userId: z.string().cuid(),
    courseId: z.string().cuid(),
  })
  .strict();

export const courseOwnerAgreementBodySchema = z
  .object({
    courseId: z.string().cuid().nullable().optional(),
    companySourcedOwnerRate: rateSchema,
    ownerSourcedOwnerRate: rateSchema,
    reason: reasonSchema,
  })
  .strict();

export const courseOwnerCaptureBodySchema = z
  .object({
    token: z.string().trim().regex(/^[a-f0-9]{64}$/),
    courseSlug: z.string().trim().min(1).max(200),
  })
  .strict();

export const courseOwnerDashboardQuerySchema = z
  .object({
    courseId: z.string().cuid().optional(),
    from: z.string().datetime().optional(),
    to: z.string().datetime().optional(),
  })
  .strict();

export const courseOwnerReconcileBodySchema = z
  .object({
    paymentRequestId: z.string().cuid().optional(),
    appleIapPurchaseId: z.string().cuid().optional(),
    channel: z.enum(["COMPANY_SOURCED", "OWNER_SOURCED", "UNKNOWN"]),
    applyPayable: z.boolean(),
    companySourcedOwnerRate: rateSchema.optional(),
    ownerSourcedOwnerRate: rateSchema.optional(),
    evidence: evidenceSchema,
    reason: reasonSchema,
  })
  .strict()
  .refine((body) => Boolean(body.paymentRequestId) !== Boolean(body.appleIapPurchaseId), {
    message: "حدد عملية Cliq أو Apple واحدة.",
  })
  .refine(
    (body) =>
      !body.applyPayable ||
      (Boolean(body.companySourcedOwnerRate) && Boolean(body.ownerSourcedOwnerRate)),
    { message: "احتساب المستحقات التاريخية يتطلب النسب المعتمدة صراحة." },
  );

export const courseOwnerCorrectBodySchema = z
  .object({
    allocationId: z.string().cuid(),
    channel: z.enum(["COMPANY_SOURCED", "OWNER_SOURCED"]),
    evidence: evidenceSchema,
    reason: reasonSchema,
  })
  .strict();

export const courseOwnerSettlementBodySchema = z
  .object({
    amount: z.string().trim().regex(/^\d+(\.\d{1,3})?$/),
    note: reasonSchema,
    evidence: evidenceSchema,
  })
  .strict();

export const courseOwnerRefundBodySchema = z
  .object({
    paymentRequestId: z.string().cuid().optional(),
    appleIapPurchaseId: z.string().cuid().optional(),
    amount: z.string().trim().regex(/^\d+(\.\d{1,3})?$/),
    reason: reasonSchema,
    evidence: evidenceSchema,
  })
  .strict()
  .refine((body) => Boolean(body.paymentRequestId) !== Boolean(body.appleIapPurchaseId), {
    message: "حدد عملية Cliq أو Apple واحدة.",
  });

export const courseOwnerSettingsPatchSchema = z
  .object({
    enabled: z.boolean().optional(),
    attributionWindowDays: z.number().int().min(1).max(365).optional(),
    reason: reasonSchema,
  })
  .strict();

export const courseOwnerListQuerySchema = z
  .object({
    q: z.string().trim().max(200).optional(),
  })
  .strict();
