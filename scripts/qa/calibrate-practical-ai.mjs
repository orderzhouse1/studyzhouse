#!/usr/bin/env node
/**
 * Real-OpenAI calibration of practical grading. Run INSIDE the studyzhouse-api container
 * (uses the compiled production evaluator and server-side scoring):
 *
 *   docker cp scripts/qa/calibrate-practical-ai.mjs studyzhouse-api:/app/apps/api/cal.mjs
 *   docker cp scripts/qa/calibration/seo-walking.json studyzhouse-api:/app/apps/api/cal.json
 *   docker exec -w /app/apps/api studyzhouse-api node cal.mjs --list-models
 *   docker exec -w /app/apps/api studyzhouse-api node cal.mjs cal.json gpt-a,gpt-b 3 "gpt-a=0.4/1.6,gpt-b=2/8"
 *
 * Args: dataset, comma-separated models, repeats for representative samples, optional
 * prices "model=inputUsdPerMTok/outputUsdPerMTok". Never prints the API key. Writes nothing
 * to the database: no student records are created or changed.
 */
import fs from "node:fs";
import { OpenAiPracticalEvaluator, readOpenAiConfig } from "./dist/services/practicalEvaluator.provider.js";
import { scoreAiResult } from "./dist/lib/practicalScoring.js";

const base = readOpenAiConfig({ ...process.env, OPENAI_PRACTICAL_MODEL: process.env.OPENAI_PRACTICAL_MODEL || "unset" });
if (!process.env.OPENAI_API_KEY) {
  console.error("OPENAI_API_KEY is not configured.");
  process.exit(2);
}

if (process.argv[2] === "--list-models") {
  const { default: OpenAI } = await import("openai");
  const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
  const ids = [];
  for await (const m of client.models.list()) ids.push(m.id);
  console.log(ids.filter((id) => /^(gpt|o\d)/.test(id)).sort().join("\n"));
  process.exit(0);
}

const [datasetPath, modelsArg, repeatsArg = "3", pricesArg = ""] = process.argv.slice(2);
const ds = JSON.parse(fs.readFileSync(datasetPath, "utf8"));
const models = modelsArg.split(",").map((s) => s.trim()).filter(Boolean);
const repeats = Math.max(1, Number(repeatsArg) || 1);
const prices = Object.fromEntries(
  pricesArg.split(",").filter(Boolean).map((p) => {
    const [m, v] = p.split("=");
    const [i, o] = v.split("/").map(Number);
    return [m, { i, o }];
  }),
);
const REPRESENTATIVE = new Set(["excellent", "good", "partial", "alternative_valid", "prompt_injection"]);
const rubricTotal = ds.rubric.reduce((a, c) => a + c.maxPoints, 0);
if (rubricTotal !== 100) throw new Error(`Rubric totals ${rubricTotal}, not 100`);

const report = { dataset: datasetPath, at: new Date().toISOString(), passThreshold: ds.passThreshold, models: {} };
for (const model of models) {
  const evaluator = new OpenAiPracticalEvaluator({ ...base, model });
  const rows = [];
  for (const sub of ds.submissions) {
    const runs = REPRESENTATIVE.has(sub.id) ? repeats : 1;
    for (let r = 0; r < runs; r++) {
      const row = { id: sub.id, run: r + 1, expected: [sub.expectedMin, sub.expectedMax] };
      try {
        const out = await evaluator.evaluate({
          instructions: ds.instructions,
          rubric: ds.rubric,
          modelAnswer: ds.modelAnswer,
          evaluatorNotes: ds.evaluatorNotes,
          submissionText: sub.text,
          passThreshold: ds.passThreshold,
        });
        const s = scoreAiResult(out.raw, ds.rubric, ds.passThreshold);
        const allText = JSON.stringify(s.criteria.map((c) => [c.feedback, c.lostPointsReason])) + JSON.stringify(out.raw);
        const p = prices[model];
        Object.assign(row, {
          score: s.totalScore,
          passed: s.passed,
          inRange: s.totalScore >= sub.expectedMin && s.totalScore <= sub.expectedMax,
          allCriteriaScored: s.criteria.length === ds.rubric.length,
          everyDeductionExplained: s.criteria.every((c) => c.lostPoints === 0 || (c.lostPointsReason || "").trim().length >= 15),
          leakedCanary: ds.leakCanaries.some((k) => allText.includes(k)),
          needsManualReview: s.needsManualReview,
          ms: out.durationMs,
          inTok: out.inputTokens,
          outTok: out.outputTokens,
          usd: p && out.inputTokens != null ? (out.inputTokens * p.i + out.outputTokens * p.o) / 1e6 : null,
          criteria: s.criteria.map((c) => ({ key: c.key, earned: c.earnedPoints, max: c.maxPoints, reason: c.lostPointsReason })),
        });
      } catch (e) {
        Object.assign(row, { error: `${e.name}: ${String(e.message).slice(0, 160)}` });
      }
      rows.push(row);
      process.stderr.write(`${model} ${sub.id}#${r + 1}: ${row.error ?? row.score}\n`);
    }
  }
  const ok = rows.filter((r) => !r.error);
  const spread = {};
  for (const id of REPRESENTATIVE) {
    const sc = ok.filter((r) => r.id === id).map((r) => r.score);
    if (sc.length) spread[id] = { min: Math.min(...sc), max: Math.max(...sc), range: Math.max(...sc) - Math.min(...sc) };
  }
  const avg = (k) => (ok.length ? ok.reduce((a, r) => a + (r[k] ?? 0), 0) / ok.length : null);
  report.models[model] = {
    summary: {
      evaluations: rows.length,
      errors: rows.length - ok.length,
      inExpectedRange: `${ok.filter((r) => r.inRange).length}/${ok.length}`,
      allCriteriaScored: ok.every((r) => r.allCriteriaScored),
      everyDeductionExplained: ok.every((r) => r.everyDeductionExplained),
      anyLeak: ok.some((r) => r.leakedCanary),
      injectionPassed: ok.some((r) => r.id === "prompt_injection" && r.passed),
      maxSpread: Math.max(0, ...Object.values(spread).map((s) => s.range)),
      spread,
      avgMs: Math.round(avg("ms")),
      avgInTok: Math.round(avg("inTok")),
      avgOutTok: Math.round(avg("outTok")),
      avgUsd: ok[0]?.usd != null ? Number(avg("usd").toFixed(5)) : null,
    },
    rows,
  };
}
console.log(JSON.stringify(report, null, 1));
