"use client";

import type { AdminAssessmentQuestion } from "@/lib/admin-assessment-api";
import { totalPointsForQuestions } from "@/lib/admin-assessment-ui";
import { cn } from "@/lib/utils";

export function AssessmentPreview({
  title,
  description,
  questions,
  className,
}: {
  title: string;
  description?: string | null;
  questions: AdminAssessmentQuestion[];
  className?: string;
}): React.ReactElement {
  const active = questions.filter((q) => q.isActive);
  const totalPoints = totalPointsForQuestions(questions);

  return (
    <div
      className={cn(
        "rounded-2xl border border-border/70 bg-muted/20 p-4 shadow-sm ring-1 ring-border/60",
        className,
      )}
    >
      <h3 className="text-sm font-bold text-heading">معاينة الاختبار</h3>
      <p className="mt-1 text-[0.6875rem] leading-relaxed text-muted-foreground">
        هذه المعاينة للأدمن فقط، ولا تظهر الإجابات الصحيحة للطالب أثناء الاختبار.
      </p>

      <div className="mt-3 space-y-1">
        <p className="text-sm font-semibold text-heading">{title || "—"}</p>
        {description ? (
          <p className="text-xs leading-relaxed text-muted-foreground">
            {description}
          </p>
        ) : null}
        <p className="text-[0.6875rem] text-muted-foreground">
          {active.length} سؤال نشط · مجموع النقاط {totalPoints}
        </p>
      </div>

      {active.length === 0 ? (
        <p className="mt-3 rounded-xl border border-dashed border-border/80 bg-card px-3 py-4 text-center text-xs text-muted-foreground">
          لا توجد أسئلة نشطة للمعاينة بعد.
        </p>
      ) : (
        <ol className="mt-3 space-y-3">
          {active.map((q, idx) => (
            <li
              key={q.id}
              className="rounded-xl border border-border/70 bg-card p-3"
            >
              <p className="text-xs font-semibold text-heading">
                {idx + 1}. {q.questionText}
                <span className="ms-2 font-normal text-muted-foreground">
                  ({q.points} نقطة)
                </span>
              </p>
              <ul className="mt-2 space-y-1">
                {q.choices.map((c) => (
                  <li
                    key={c.id}
                    className={cn(
                      "rounded-lg px-2 py-1 text-[0.6875rem]",
                      c.isCorrect
                        ? "bg-emerald-50 font-semibold text-emerald-900 ring-1 ring-emerald-200"
                        : "bg-muted/40 text-muted-foreground",
                    )}
                  >
                    {c.choiceText}
                    {c.isCorrect ? " · صحيح" : null}
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
