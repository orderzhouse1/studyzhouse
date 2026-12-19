import { EvaluationJobStatus } from "@prisma/client";

import { prisma } from "../lib/prisma.js";
import { activationGrants, getActivation } from "./practicalActivation.service.js";

/**
 * Financial gate for real practical-AI provider calls. FAIL-CLOSED.
 *
 * PRACTICAL_AI_BILLING_STATUS must be set explicitly by the owner after billing has been verified:
 *   - "verified_free":   the provider project is confirmed unbilled (free tier). Daily limit applies;
 *                        the provider's own quota (429) defers jobs.
 *   - "verified_budget": billed usage is authorized up to PRACTICAL_AI_MONTHLY_BUDGET_USD (> 0) and
 *                        per-token pricing is configured for the active provider.
 * Any other value — unset, "free", "unknown", typos — blocks every real provider call.
 *
 * Budget accounting (calendar month, UTC), evaluated under a Postgres advisory lock so concurrent
 * workers / previews cannot over-commit:
 *   recorded evaluation cost
 * + recorded admin-preview cost (audit log)
 * + one reservation per RUNNING job (in-flight or stale; released when it finishes or is reclaimed)
 * + one reservation per in-flight admin preview in this process
 * + one reservation per extra provider attempt this month (failed / retried calls whose cost was not recorded)
 * + this call's reservation
 * must be <= budget. This is an application-level estimate and does not replace provider-side caps.
 */
export type BudgetDecision = "ok" | "billing-unverified" | "budget-exhausted" | "budget-misconfigured";

export const BUDGET_LOCK_KEY = 4207311;
let inFlightPreviews = 0;

export function billingStatus(env = process.env): "verified_free" | "verified_budget" | "unverified" {
  const s = env.PRACTICAL_AI_BILLING_STATUS?.trim().toLowerCase();
  return s === "verified_free" || s === "verified_budget" ? s : "unverified";
}

/**
 * Effective billing authorization: the env status (ops override), otherwise the SUPER_ADMIN activation
 * stored in the database (always budgeted mode; its budget can only lower the env ceiling).
 */
export async function effectiveBilling(
  env = process.env,
): Promise<{ status: "verified_free" | "verified_budget" | "unverified"; budgetUsd: number; source: "env" | "admin" | "none" }> {
  const envStatus = billingStatus(env);
  const envBudget = Number(env.PRACTICAL_AI_MONTHLY_BUDGET_USD);
  if (envStatus !== "unverified") return { status: envStatus, budgetUsd: envBudget, source: "env" };
  const a = await getActivation();
  if (!activationGrants(a)) return { status: "unverified", budgetUsd: 0, source: "none" };
  const adminBudget = Number(a.monthlyBudgetUsd);
  const budgetUsd = envBudget > 0 ? Math.min(envBudget, adminBudget) : adminBudget;
  return { status: "verified_budget", budgetUsd, source: "admin" };
}

function activeProviderPriced(env: NodeJS.ProcessEnv): boolean {
  const p = env.PRACTICAL_AI_PROVIDER?.trim().toLowerCase() || "gemini";
  const pos = (v?: string) => Number(v) > 0;
  if (p === "openai") return pos(env.OPENAI_INPUT_USD_PER_MTOK) && pos(env.OPENAI_OUTPUT_USD_PER_MTOK);
  return pos(env.PRACTICAL_GEMINI_INPUT_USD_PER_MTOK) && pos(env.PRACTICAL_GEMINI_OUTPUT_USD_PER_MTOK);
}

export function monthStartUtc(now = new Date()): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
}

/** Committed spend + reservations for the current month, in micro-USD. Must be called inside the lock. */
export async function committedMicroUsd(
  tx: Pick<typeof prisma, "practicalEvaluation" | "evaluationJob" | "auditLog">,
  reserveMicro: number,
  now = new Date(),
): Promise<number> {
  const since = monthStartUtc(now);
  const [evals, running, jobs, previews] = await Promise.all([
    tx.practicalEvaluation.aggregate({ where: { createdAt: { gte: since }, isMock: false }, _sum: { costMicroUsd: true } }),
    tx.evaluationJob.count({ where: { status: EvaluationJobStatus.RUNNING } }),
    tx.evaluationJob.findMany({ where: { updatedAt: { gte: since }, attempts: { gt: 1 } }, select: { attempts: true } }),
    tx.auditLog.findMany({ where: { action: "PRACTICAL_AI_PREVIEW", createdAt: { gte: since } }, select: { metadataJson: true } }),
  ]);
  const previewCost = previews.reduce((s, p) => {
    const m = p.metadataJson as { costMicroUsd?: number; isMock?: boolean } | null;
    if (m?.isMock) return s;
    return s + (typeof m?.costMicroUsd === "number" ? m.costMicroUsd : reserveMicro);
  }, 0);
  const extraAttempts = jobs.reduce((s, j) => s + (j.attempts - 1), 0);
  return (
    (evals._sum.costMicroUsd ?? 0) + previewCost + (running + inFlightPreviews + extraAttempts) * reserveMicro
  );
}

/**
 * Decide whether one more real provider call is allowed.
 * `kind = "job"`: the calling job is already RUNNING, so it is already counted among RUNNING reservations.
 * `kind = "preview"`: on "ok", the caller MUST call the returned release() when the call finishes.
 */
export async function reservePracticalBudget(
  kind: "job" | "preview",
  env = process.env,
): Promise<{ decision: BudgetDecision; release: () => void }> {
  const noop = () => {};
  const { status, budgetUsd } = await effectiveBilling(env);
  if (status === "unverified") return { decision: "billing-unverified", release: noop };
  if (status === "verified_free") {
    if (kind === "preview") {
      inFlightPreviews++;
      return { decision: "ok", release: once(() => inFlightPreviews--) };
    }
    return { decision: "ok", release: noop };
  }
  const reserveUsd = Number(env.PRACTICAL_AI_RESERVE_USD_PER_EVAL);
  if (!(budgetUsd > 0) || !(reserveUsd > 0) || !activeProviderPriced(env)) {
    return { decision: "budget-misconfigured", release: noop };
  }
  const reserveMicro = Math.ceil(reserveUsd * 1_000_000);
  const budgetMicro = Math.floor(budgetUsd * 1_000_000);
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${BUDGET_LOCK_KEY})`;
    const committed = await committedMicroUsd(tx, reserveMicro);
    // A job is already counted as RUNNING; a preview adds its own reservation.
    const needed = committed + (kind === "preview" ? reserveMicro : 0);
    if (needed > budgetMicro) return { decision: "budget-exhausted" as const, release: noop };
    if (kind === "preview") {
      inFlightPreviews++;
      return { decision: "ok" as const, release: once(() => inFlightPreviews--) };
    }
    return { decision: "ok" as const, release: noop };
  });
}

function once(fn: () => void) {
  let done = false;
  return () => {
    if (!done) {
      done = true;
      fn();
    }
  };
}

/** Test hook. */
export function __inFlightPreviews() {
  return inFlightPreviews;
}
