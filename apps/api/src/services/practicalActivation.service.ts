import type { Request } from "express";

import { AppError } from "../lib/AppError.js";
import { prisma } from "../lib/prisma.js";
import { writeAuditLog } from "./audit.service.js";

/**
 * Owner/SUPER_ADMIN activation of real practical AI grading, stored in AppSetting so it can be
 * switched on or off without a deployment. It never claims the provider project is free: enabling
 * records explicit attestations and always runs in budgeted mode (env pricing + budget required).
 */
export const ACTIVATION_KEY = "practical_ai_activation";

export type ActivationAttestations = {
  /** The API project's data-processing terms allow processing student work (e.g. paid tier: content not used for training). */
  dataProcessingTermsConfirmed: boolean;
  /** Student age and regional eligibility for the provider's terms has been reviewed. */
  ageAndRegionConfirmed: boolean;
  /** Spending on this API project up to the monthly cap is authorized by its owner. */
  spendingAuthorized: boolean;
};

export type ActivationState = {
  enabled: boolean;
  attestations: ActivationAttestations;
  monthlyBudgetUsd: number | null;
  note: string | null;
  updatedBy: string | null;
  updatedAt: string | null;
};

const EMPTY: ActivationState = {
  enabled: false,
  attestations: { dataProcessingTermsConfirmed: false, ageAndRegionConfirmed: false, spendingAuthorized: false },
  monthlyBudgetUsd: null,
  note: null,
  updatedBy: null,
  updatedAt: null,
};

let cache: { at: number; value: ActivationState } | null = null;
const TTL_MS = 15_000;

export function __resetActivationCache() {
  cache = null;
}

export async function getActivation(): Promise<ActivationState> {
  if (cache && Date.now() - cache.at < TTL_MS) return cache.value;
  const row = await prisma.appSetting.findUnique({ where: { key: ACTIVATION_KEY } });
  const v = row ? { ...EMPTY, ...(row.valueJson as Partial<ActivationState>) } : EMPTY;
  cache = { at: Date.now(), value: v };
  return v;
}

/** Active only when enabled AND every attestation is true. */
export function activationGrants(a: ActivationState): boolean {
  const t = a.attestations;
  return a.enabled && t.dataProcessingTermsConfirmed && t.ageAndRegionConfirmed && t.spendingAuthorized;
}

export async function setActivationSuperAdmin(
  input: { enabled: boolean; attestations: ActivationAttestations; monthlyBudgetUsd: number | null; note: string | null },
  actorId: string,
  req: Request,
): Promise<ActivationState> {
  if (input.enabled) {
    const t = input.attestations;
    if (!t.dataProcessingTermsConfirmed || !t.ageAndRegionConfirmed || !t.spendingAuthorized) {
      throw new AppError("ATTESTATIONS_REQUIRED", "لا يمكن التفعيل قبل تأكيد جميع الشروط الثلاثة.", 400);
    }
    if (!(input.monthlyBudgetUsd && input.monthlyBudgetUsd > 0)) {
      throw new AppError("BUDGET_REQUIRED", "حدّد سقفًا شهريًا بالدولار أكبر من صفر.", 400);
    }
  }
  const value: ActivationState = { ...input, updatedBy: actorId, updatedAt: new Date().toISOString() };
  await prisma.appSetting.upsert({
    where: { key: ACTIVATION_KEY },
    create: { key: ACTIVATION_KEY, valueJson: value },
    update: { valueJson: value },
  });
  cache = null;
  await writeAuditLog({
    actorId,
    action: input.enabled ? "PRACTICAL_AI_GRADING_ENABLED" : "PRACTICAL_AI_GRADING_DISABLED",
    entityType: "AppSetting",
    entityId: ACTIVATION_KEY,
    metadata: { attestations: input.attestations, monthlyBudgetUsd: input.monthlyBudgetUsd, note: input.note },
    req,
  });
  return value;
}
