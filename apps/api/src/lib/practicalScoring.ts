import { aiEvaluationResultSchema, isPracticalPass, type AiEvaluationResult } from "@studyhouse/shared";

export type RubricSnapshotCriterion = {
  key: string;
  title: string;
  description: string;
  satisfactory: string;
  maxPoints: number;
};

export class InvalidAiResultError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidAiResultError";
  }
}

/** Structurally valid output that the model itself is not sure about. Never turned into a pass or a fail. */
export class UncertainAiResultError extends InvalidAiResultError {
  constructor(message: string) {
    super(message);
    this.name = "UncertainAiResultError";
  }
}

export type ScoredCriterion = {
  key: string;
  title: string;
  maxPoints: number;
  earnedPoints: number;
  lostPoints: number;
  feedback: string;
  lostPointsReason: string;
  evidence: string[];
};

export type ScoredEvaluation = {
  totalScore: number;
  lostPoints: number;
  passed: boolean;
  needsManualReview: boolean;
  criteria: ScoredCriterion[];
  ai: AiEvaluationResult;
};

export function validateRubric(criteria: { key: string; maxPoints: number }[]): string[] {
  const errors: string[] = [];
  if (criteria.length === 0) errors.push("أضف معيار تقييم واحدًا على الأقل.");
  const keys = new Set<string>();
  for (const c of criteria) {
    if (keys.has(c.key)) errors.push(`المعيار "${c.key}" مكرر.`);
    keys.add(c.key);
    if (!Number.isInteger(c.maxPoints) || c.maxPoints <= 0) errors.push(`درجة المعيار "${c.key}" غير صالحة.`);
  }
  const total = criteria.reduce((a, c) => a + c.maxPoints, 0);
  if (total !== 100) errors.push(`مجموع درجات المعايير يجب أن يساوي 100 بالضبط (الحالي: ${total}).`);
  return errors;
}

/**
 * Validate the raw model output against the rubric snapshot and compute the
 * business decision server-side. The model's own arithmetic is never trusted.
 */
export function scoreAiResult(
  raw: unknown,
  rubric: RubricSnapshotCriterion[],
  passThreshold: number,
): ScoredEvaluation {
  const parsed = aiEvaluationResultSchema.safeParse(raw);
  if (!parsed.success) throw new InvalidAiResultError("AI result does not match schema");
  const ai = parsed.data;

  const byKey = new Map(rubric.map((c) => [c.key, c]));
  const seen = new Set<string>();
  for (const c of ai.criteria) {
    if (!byKey.has(c.criterion_id)) throw new InvalidAiResultError(`Unknown criterion ${c.criterion_id}`);
    if (seen.has(c.criterion_id)) throw new InvalidAiResultError(`Duplicate criterion ${c.criterion_id}`);
    seen.add(c.criterion_id);
    const max = byKey.get(c.criterion_id)!.maxPoints;
    if (!Number.isFinite(c.earned_points) || c.earned_points < 0 || c.earned_points > max) {
      throw new InvalidAiResultError(`Criterion ${c.criterion_id} score out of range`);
    }
  }
  for (const c of rubric) {
    if (!seen.has(c.key)) throw new InvalidAiResultError(`Missing criterion ${c.key}`);
  }

  const criteria: ScoredCriterion[] = rubric.map((r) => {
    const a = ai.criteria.find((c) => c.criterion_id === r.key)!;
    const earned = Math.round(a.earned_points);
    return {
      key: r.key,
      title: r.title,
      maxPoints: r.maxPoints,
      earnedPoints: earned,
      lostPoints: r.maxPoints - earned,
      feedback: a.feedback,
      lostPointsReason: a.lost_points_reason,
      evidence: a.evidence.slice(0, 5),
    };
  });
  const totalScore = criteria.reduce((s, c) => s + c.earnedPoints, 0);
  const lostPoints = criteria.reduce((s, c) => s + c.lostPoints, 0);
  if (totalScore + lostPoints !== 100) throw new InvalidAiResultError("Points do not sum to 100");

  const needsManualReview =
    ai.evaluation_status === "needs_manual_review" || ai.uncertainty === "high";

  return {
    totalScore,
    lostPoints,
    // An off-topic or unreadable document can never pass, whatever points the model attached to it.
    passed: isPracticalPass(totalScore, passThreshold) && ai.evaluation_status !== "off_topic" && ai.evaluation_status !== "unreadable_or_empty",
    needsManualReview,
    criteria,
    ai,
  };
}

/**
 * Strict reading of a scored result for the professional track, where no human decides:
 * - "resubmit": the document is unusable; the student uploads a new file and keeps the attempt.
 * - "uncertain": not reliable enough to decide; evaluate again automatically.
 * - "decided": a normal pass/fail.
 */
export function professionalOutcome(s: ScoredEvaluation, passThreshold: number): "decided" | "resubmit" | "uncertain" {
  if (s.ai.evaluation_status === "unreadable_or_empty") return "resubmit";
  if (s.needsManualReview) return "uncertain";
  // Contradictory: called off-topic but given a passing score.
  if (s.ai.evaluation_status === "off_topic" && isPracticalPass(s.totalScore, passThreshold)) return "uncertain";
  return "decided";
}

/** Templates for common content-writing tasks (fully editable by admins). */
export const CONTENT_WRITING_RUBRIC_TEMPLATES: Record<string, { label: string; criteria: RubricSnapshotCriterion[] }> = {
  seo_article: {
    label: "مقال SEO",
    criteria: [
      { key: "requirements", title: "الالتزام بمتطلبات المهمة", description: "تغطية كل المتطلبات المحددة في التعليمات (الطول، الكلمات المفتاحية، الجمهور، الهدف).", satisfactory: "كل المتطلبات مستوفاة مع انحرافات بسيطة فقط.", maxPoints: 25 },
      { key: "content_quality", title: "جودة المحتوى", description: "دقة المعلومات وعمقها وقيمتها للقارئ وأصالة الطرح.", satisfactory: "محتوى دقيق ومفيد يجيب عن نية البحث.", maxPoints: 25 },
      { key: "language_style", title: "اللغة والأسلوب", description: "سلامة اللغة والنحو والإملاء، ووضوح الأسلوب وملاءمته للجمهور.", satisfactory: "أخطاء لغوية نادرة وأسلوب واضح.", maxPoints: 20 },
      { key: "seo", title: "جودة السيو", description: "استخدام طبيعي للكلمة المفتاحية، عناوين H2/H3 مناسبة، وصف ميتا، روابط داخلية عند الطلب.", satisfactory: "تطبيق سليم لأساسيات السيو دون حشو.", maxPoints: 20 },
      { key: "structure", title: "التنظيم والتنسيق", description: "مقدمة وخاتمة، تسلسل منطقي، فقرات قصيرة، قوائم عند الحاجة.", satisfactory: "بنية واضحة وسهلة القراءة.", maxPoints: 10 },
    ],
  },
  product_description: {
    label: "وصف منتج",
    criteria: [
      { key: "requirements", title: "الالتزام بالمتطلبات", description: "ذكر كل مواصفات المنتج المطلوبة والالتزام بالطول.", satisfactory: "كل المواصفات المطلوبة مذكورة.", maxPoints: 30 },
      { key: "persuasion", title: "الإقناع والفائدة", description: "تحويل المزايا إلى فوائد للعميل ودعوة واضحة لاتخاذ إجراء.", satisfactory: "فوائد واضحة ودعوة مناسبة لاتخاذ إجراء.", maxPoints: 30 },
      { key: "language_style", title: "اللغة والأسلوب", description: "سلامة اللغة وملاءمة النبرة للعلامة التجارية.", satisfactory: "لغة سليمة ونبرة متسقة.", maxPoints: 25 },
      { key: "structure", title: "التنظيم", description: "سهولة المسح البصري: عنوان، نقاط، فقرات قصيرة.", satisfactory: "تنسيق يسهل القراءة السريعة.", maxPoints: 15 },
    ],
  },
  social_post: {
    label: "منشورات سوشال ميديا",
    criteria: [
      { key: "requirements", title: "الالتزام بالمتطلبات", description: "عدد المنشورات والمنصة والهدف المحدد.", satisfactory: "كل المنشورات المطلوبة موجودة وتخدم الهدف.", maxPoints: 30 },
      { key: "hook_engagement", title: "الجذب والتفاعل", description: "قوة الافتتاحية ودعوة للتفاعل.", satisfactory: "افتتاحيات جذابة ودعوات تفاعل واضحة.", maxPoints: 30 },
      { key: "language_style", title: "اللغة والنبرة", description: "ملاءمة اللغة للمنصة والجمهور.", satisfactory: "نبرة مناسبة ولغة سليمة.", maxPoints: 25 },
      { key: "format", title: "التنسيق", description: "الطول المناسب والوسوم والرموز عند الحاجة.", satisfactory: "تنسيق ملائم للمنصة.", maxPoints: 15 },
    ],
  },
};
