import type { Request } from "express";

import { prisma } from "../lib/prisma.js";
import { writeAuditLog } from "./audit.service.js";

/**
 * Real practical AI grading ON/OFF switch, stored in AppSetting so SUPER_ADMIN can change it without a
 * deployment. OFF by default. There are no application-imposed spending limits: the provider's own
 * quotas apply, and quota/transient errors defer jobs without consuming student attempts.
 */
export const ACTIVATION_KEY = "practical_ai_activation";

export type ActivationState = {
  enabled: boolean;
  updatedBy: string | null;
  updatedAt: string | null;
};

let cache: { at: number; value: ActivationState } | null = null;
const TTL_MS = 15_000;

export function __resetActivationCache() {
  cache = null;
}

export async function getActivation(): Promise<ActivationState> {
  if (cache && Date.now() - cache.at < TTL_MS) return cache.value;
  const row = await prisma.appSetting.findUnique({ where: { key: ACTIVATION_KEY } });
  const v = (row?.valueJson ?? {}) as Partial<ActivationState>;
  const value: ActivationState = { enabled: v.enabled === true, updatedBy: v.updatedBy ?? null, updatedAt: v.updatedAt ?? null };
  cache = { at: Date.now(), value };
  return value;
}

/** True when SUPER_ADMIN has switched real grading on. */
export async function gradingEnabled(): Promise<boolean> {
  return (await getActivation()).enabled;
}

export async function setActivationSuperAdmin(input: { enabled: boolean }, actorId: string, req: Request): Promise<ActivationState> {
  const value: ActivationState = { enabled: input.enabled, updatedBy: actorId, updatedAt: new Date().toISOString() };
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
    metadata: { enabled: input.enabled },
    req,
  });
  return value;
}
