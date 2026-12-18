import { Prisma } from "@prisma/client";
import { REFERRAL_FEATURE_SETTING_KEY } from "@studyhouse/shared";

import { prisma } from "../lib/prisma.js";
import { money } from "../lib/referralMoney.js";

export type ReferralProgramSettings = {
  enabled: boolean;
  defaultCommissionRate: string;
  attributionWindowDays: number;
  holdingPeriodDays: number;
  minWithdrawalAmount: string;
};

export const DEFAULT_REFERRAL_PROGRAM_SETTINGS: ReferralProgramSettings = {
  enabled: false,
  defaultCommissionRate: "0.15",
  attributionWindowDays: 30,
  /** Never shorter than typical Cliq manual refund review window. */
  holdingPeriodDays: 14,
  minWithdrawalAmount: "5",
};

function normalizeSettings(raw: unknown): ReferralProgramSettings {
  const base = { ...DEFAULT_REFERRAL_PROGRAM_SETTINGS };
  if (!raw || typeof raw !== "object") return base;
  const o = raw as Record<string, unknown>;
  if (typeof o.enabled === "boolean") base.enabled = o.enabled;
  if (typeof o.defaultCommissionRate === "number") {
    base.defaultCommissionRate = money(o.defaultCommissionRate).toFixed();
  } else if (typeof o.defaultCommissionRate === "string") {
    base.defaultCommissionRate = money(o.defaultCommissionRate).toFixed();
  }
  if (typeof o.attributionWindowDays === "number" && o.attributionWindowDays > 0) {
    base.attributionWindowDays = Math.floor(o.attributionWindowDays);
  }
  if (typeof o.holdingPeriodDays === "number" && o.holdingPeriodDays >= 0) {
    base.holdingPeriodDays = Math.floor(o.holdingPeriodDays);
  }
  if (typeof o.minWithdrawalAmount === "string" || typeof o.minWithdrawalAmount === "number") {
    base.minWithdrawalAmount = money(o.minWithdrawalAmount).toFixed();
  }
  return base;
}

export async function getReferralProgramSettings(): Promise<ReferralProgramSettings> {
  const row = await prisma.appSetting.findUnique({
    where: { key: REFERRAL_FEATURE_SETTING_KEY },
  });
  return normalizeSettings(row?.valueJson);
}

export async function isReferralProgramEnabled(): Promise<boolean> {
  const settings = await getReferralProgramSettings();
  return settings.enabled;
}

/** Floor matching typical Cliq manual refund review; never allow shorter holding. */
export const MIN_REFERRAL_HOLDING_PERIOD_DAYS = 14;

export async function upsertReferralProgramSettings(
  patch: Partial<ReferralProgramSettings>,
  actorId?: string | null,
): Promise<ReferralProgramSettings> {
  const current = await getReferralProgramSettings();
  const holdingRaw =
    patch.holdingPeriodDays ?? current.holdingPeriodDays;
  const holdingPeriodDays = Math.max(
    MIN_REFERRAL_HOLDING_PERIOD_DAYS,
    Math.floor(holdingRaw),
  );
  const next: ReferralProgramSettings = {
    ...current,
    ...patch,
    holdingPeriodDays,
    defaultCommissionRate: money(
      patch.defaultCommissionRate ?? current.defaultCommissionRate,
    ).toFixed(),
    minWithdrawalAmount: money(
      patch.minWithdrawalAmount ?? current.minWithdrawalAmount,
    ).toFixed(),
  };

  await prisma.appSetting.upsert({
    where: { key: REFERRAL_FEATURE_SETTING_KEY },
    create: {
      key: REFERRAL_FEATURE_SETTING_KEY,
      valueJson: next as unknown as Prisma.InputJsonValue,
    },
    update: {
      valueJson: next as unknown as Prisma.InputJsonValue,
    },
  });

  if (actorId) {
    const { writeAuditLog } = await import("./audit.service.js");
    await writeAuditLog({
      actorId,
      action: "REFERRAL_PROGRAM_SETTINGS_UPDATED",
      entityType: "AppSetting",
      entityId: REFERRAL_FEATURE_SETTING_KEY,
      metadata: { before: current, after: next },
    });
  }

  return next;
}

/**
 * Courses are ineligible until Super Admin explicitly configures them.
 * Requires: CourseReferralConfig row + isEligible=true + maxCommissionRate (margin ceiling).
 * Missing config never inherits a silent “eligible” default.
 */
export async function resolveCourseCommissionRate(courseId: string): Promise<{
  eligible: boolean;
  rate: Prisma.Decimal;
  maxRate: Prisma.Decimal | null;
  reason?: string;
}> {
  const [settings, config] = await Promise.all([
    getReferralProgramSettings(),
    prisma.courseReferralConfig.findUnique({ where: { courseId } }),
  ]);

  if (!settings.enabled) {
    return {
      eligible: false,
      rate: money(0),
      maxRate: null,
      reason: "program_disabled",
    };
  }

  if (!config) {
    return {
      eligible: false,
      rate: money(0),
      maxRate: null,
      reason: "course_not_configured",
    };
  }

  if (!config.isEligible) {
    return {
      eligible: false,
      rate: money(0),
      maxRate:
        config.maxCommissionRate != null ? money(config.maxCommissionRate) : null,
      reason: "course_marked_ineligible",
    };
  }

  if (config.maxCommissionRate == null) {
    return {
      eligible: false,
      rate: money(0),
      maxRate: null,
      reason: "margin_ceiling_missing",
    };
  }

  let rate = money(settings.defaultCommissionRate);
  if (config.commissionRate != null) {
    rate = money(config.commissionRate);
  }
  const maxRate = money(config.maxCommissionRate);
  if (rate.greaterThan(maxRate)) {
    rate = maxRate;
  }
  if (!rate.greaterThan(0)) {
    return {
      eligible: false,
      rate: money(0),
      maxRate,
      reason: "non_positive_rate",
    };
  }
  return { eligible: true, rate, maxRate };
}
