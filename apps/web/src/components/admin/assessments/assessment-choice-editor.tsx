"use client";

import { Plus, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { DraftChoice } from "@/lib/admin-assessment-ui";
import { markCorrectChoice } from "@/lib/admin-assessment-ui";
import { cn } from "@/lib/utils";

export function AssessmentChoiceEditor({
  choices,
  lockedCount,
  disabled,
  onChange,
}: {
  choices: DraftChoice[];
  /** When true (TRUE_FALSE), prevent add/remove of choices. */
  lockedCount?: boolean;
  disabled?: boolean;
  onChange: (next: DraftChoice[]) => void;
}): React.ReactElement {
  function updateText(index: number, text: string): void {
    onChange(
      choices.map((c, i) => (i === index ? { ...c, choiceText: text } : c)),
    );
  }

  function setCorrect(index: number): void {
    onChange(markCorrectChoice(choices, index));
  }

  function removeAt(index: number): void {
    if (lockedCount || choices.length <= 2) return;
    const next = choices
      .filter((_, i) => i !== index)
      .map((c, i) => ({ ...c, sortOrder: i }));
    const hasCorrect = next.some((c) => c.isCorrect);
    onChange(hasCorrect ? next : markCorrectChoice(next, 0));
  }

  function addChoice(): void {
    if (lockedCount) return;
    onChange([
      ...choices,
      {
        choiceText: "",
        isCorrect: false,
        sortOrder: choices.length,
      },
    ]);
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <Label className="text-xs">الخيارات</Label>
        {!lockedCount ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-7 rounded-lg text-[0.6875rem]"
            disabled={disabled || choices.length >= 10}
            onClick={addChoice}
          >
            <Plus className="h-3.5 w-3.5" aria-hidden />
            إضافة خيار
          </Button>
        ) : null}
      </div>
      <ul className="space-y-2">
        {choices.map((choice, index) => (
          <li
            key={choice.id ?? `draft-${index}`}
            className={cn(
              "flex flex-col gap-2 rounded-xl border border-border/70 bg-card p-2.5 sm:flex-row sm:items-center",
              choice.isCorrect && "border-emerald-300/80 bg-emerald-50/40",
            )}
          >
            <label className="flex shrink-0 items-center gap-1.5 text-[0.6875rem] font-medium text-heading">
              <input
                type="radio"
                name="correct-choice"
                checked={choice.isCorrect}
                disabled={disabled}
                onChange={() => setCorrect(index)}
                className="accent-[hsl(var(--primary))]"
              />
              صحيح
            </label>
            <Input
              value={choice.choiceText}
              disabled={disabled}
              onChange={(e) => updateText(index, e.target.value)}
              placeholder={`نص الخيار ${index + 1}`}
              className="h-9 flex-1 rounded-lg text-sm"
            />
            {!lockedCount ? (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="h-8 shrink-0 text-red-600 hover:bg-red-50"
                disabled={disabled || choices.length <= 2}
                onClick={() => removeAt(index)}
                aria-label="حذف الخيار"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </Button>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}
