import { flushDirtySummaries, purgeOldTelemetry } from "../services/learningTelemetry.service.js";
import { runEvaluationBatch } from "../services/practicalAssignment.service.js";

/**
 * In-process durable worker. State lives in PostgreSQL (EvaluationJob rows), so a
 * restart simply resumes: QUEUED jobs are picked up and stale RUNNING locks are
 * reclaimed after 10 minutes. Safe with multiple API replicas (SKIP LOCKED).
 *
 * Disable with LEARNING_WORKER_ENABLED=false (e.g. to run it in a separate container).
 */
export function startLearningIntelWorker(env = process.env): () => void {
  if (env.LEARNING_WORKER_ENABLED === "false") return () => {};
  const timers: NodeJS.Timeout[] = [];
  const guard = (name: string, fn: () => Promise<unknown>) => {
    let running = false;
    return async () => {
      if (running) return;
      running = true;
      try {
        await fn();
      } catch (e) {
        console.error(`[learning-worker] ${name} failed:`, e instanceof Error ? e.message : e);
      } finally {
        running = false;
      }
    };
  };
  const concurrency = Math.max(1, Math.min(5, Number(env.PRACTICAL_WORKER_BATCH) || 2));
  const evalTick = guard("evaluations", () => runEvaluationBatch(concurrency));
  const summaryTick = guard("summaries", () => flushDirtySummaries({}, 300));
  const retentionDays = Number(env.TELEMETRY_RETENTION_DAYS) || 730;
  const retentionTick = guard("retention", () => purgeOldTelemetry(retentionDays));

  timers.push(setInterval(evalTick, Number(env.PRACTICAL_WORKER_INTERVAL_MS) || 5000));
  timers.push(setInterval(summaryTick, 60_000));
  timers.push(setInterval(retentionTick, 24 * 60 * 60_000));
  setTimeout(evalTick, 2000);
  for (const t of timers) t.unref();
  console.log(`[learning-worker] started (eval batch ${concurrency}, telemetry retention ${retentionDays}d)`);
  return () => timers.forEach(clearInterval);
}
