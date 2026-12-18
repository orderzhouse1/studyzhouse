"use client";

import { Loader2, Pencil, Plus } from "lucide-react";
import { useEffect, useState } from "react";

import { AssessmentChoiceEditor } from "@/components/admin/assessments/assessment-choice-editor";
import { AssessmentPreview } from "@/components/admin/assessments/assessment-preview";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  adminMessageForAssessmentError,
  createAssessmentQuestion,
  createChoice,
  deactivateAssessmentQuestion,
  deleteChoice,
  listAssessmentQuestions,
  updateAssessmentQuestion,
  updateChoice,
  type AdminAssessmentQuestion,
} from "@/lib/admin-assessment-api";
import {
  defaultMultipleChoiceChoices,
  defaultTrueFalseChoices,
  type DraftChoice,
  validateQuestionDraft,
} from "@/lib/admin-assessment-ui";
import type { AssessmentQuestionTypeInput } from "@studyhouse/shared";

type EditorMode = "closed" | "create" | "edit";

export function AssessmentQuestionBuilder({
  assessmentId,
  assessmentTitle,
  assessmentDescription,
  onSchemaNotReady,
}: {
  assessmentId: string;
  assessmentTitle: string;
  assessmentDescription?: string | null;
  onSchemaNotReady?: () => void;
}): React.ReactElement {
  const [questions, setQuestions] = useState<AdminAssessmentQuestion[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<EditorMode>("closed");
  const [editingId, setEditingId] = useState<string | null>(null);

  const [questionText, setQuestionText] = useState("");
  const [questionType, setQuestionType] =
    useState<AssessmentQuestionTypeInput>("MULTIPLE_CHOICE_SINGLE");
  const [points, setPoints] = useState(1);
  const [sortOrder, setSortOrder] = useState(0);
  const [explanation, setExplanation] = useState("");
  const [isActive, setIsActive] = useState(true);
  const [choices, setChoices] = useState<DraftChoice[]>(
    defaultMultipleChoiceChoices(),
  );

  async function load(): Promise<void> {
    setLoading(true);
    setError(null);
    try {
      const rows = await listAssessmentQuestions(assessmentId);
      setQuestions(rows);
    } catch (e) {
      const msg = adminMessageForAssessmentError(e);
      setError(msg);
      if (msg.includes("غير جاهز")) onSchemaNotReady?.();
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, [assessmentId]);

  function openCreate(): void {
    setMode("create");
    setEditingId(null);
    setQuestionText("");
    setQuestionType("MULTIPLE_CHOICE_SINGLE");
    setPoints(1);
    setSortOrder(questions.length);
    setExplanation("");
    setIsActive(true);
    setChoices(defaultMultipleChoiceChoices());
    setError(null);
  }

  function openEdit(q: AdminAssessmentQuestion): void {
    setMode("edit");
    setEditingId(q.id);
    setQuestionText(q.questionText);
    setQuestionType(q.questionType);
    setPoints(q.points);
    setSortOrder(q.sortOrder);
    setExplanation(q.explanation ?? "");
    setIsActive(q.isActive);
    setChoices(
      q.choices.map((c) => ({
        id: c.id,
        choiceText: c.choiceText,
        isCorrect: c.isCorrect,
        sortOrder: c.sortOrder,
      })),
    );
    setError(null);
  }

  function closeEditor(): void {
    setMode("closed");
    setEditingId(null);
  }

  function onTypeChange(next: AssessmentQuestionTypeInput): void {
    setQuestionType(next);
    setChoices(
      next === "TRUE_FALSE"
        ? defaultTrueFalseChoices()
        : defaultMultipleChoiceChoices(),
    );
  }

  async function saveQuestion(): Promise<void> {
    const validationError = validateQuestionDraft({
      questionText,
      questionType,
      points,
      choices,
    });
    if (validationError) {
      setError(validationError);
      return;
    }

    setBusy(true);
    setError(null);
    try {
      if (mode === "create") {
        await createAssessmentQuestion(assessmentId, {
          questionText: questionText.trim(),
          questionType,
          points,
          sortOrder,
          explanation: explanation.trim() ? explanation.trim() : null,
          isActive,
          choices: choices.map((c, idx) => ({
            choiceText: c.choiceText.trim(),
            isCorrect: c.isCorrect,
            sortOrder: idx,
          })),
        });
      } else if (mode === "edit" && editingId) {
        const existing = questions.find((q) => q.id === editingId);
        await updateAssessmentQuestion(editingId, {
          questionText: questionText.trim(),
          questionType,
          points,
          sortOrder,
          explanation: explanation.trim() ? explanation.trim() : null,
          isActive,
        });

        if (existing) {
          await syncChoices(editingId, existing.choices, choices);
        }
      }
      closeEditor();
      await load();
    } catch (e) {
      const msg = adminMessageForAssessmentError(e);
      setError(msg);
      if (msg.includes("غير جاهز")) onSchemaNotReady?.();
    } finally {
      setBusy(false);
    }
  }

  async function syncChoices(
    questionId: string,
    previous: AdminAssessmentQuestion["choices"],
    next: DraftChoice[],
  ): Promise<void> {
    const prevById = new Map(previous.map((c) => [c.id, c]));
    const keptIds = new Set(next.filter((c) => c.id).map((c) => c.id!));

    for (const old of previous) {
      if (!keptIds.has(old.id)) {
        await deleteChoice(old.id);
      }
    }

    for (let i = 0; i < next.length; i++) {
      const draft = next[i]!;
      const text = draft.choiceText.trim();
      if (draft.id && prevById.has(draft.id)) {
        const old = prevById.get(draft.id)!;
        if (
          old.choiceText !== text ||
          old.isCorrect !== draft.isCorrect ||
          old.sortOrder !== i
        ) {
          await updateChoice(draft.id, {
            choiceText: text,
            isCorrect: draft.isCorrect,
            sortOrder: i,
          });
        }
      } else {
        await createChoice(questionId, {
          choiceText: text,
          isCorrect: draft.isCorrect,
          sortOrder: i,
        });
      }
    }
  }

  async function softDeactivate(questionId: string): Promise<void> {
    if (!window.confirm("تعطيل هذا السؤال؟ لن يُحذف نهائياً.")) return;
    setBusy(true);
    setError(null);
    try {
      await deactivateAssessmentQuestion(questionId);
      await load();
    } catch (e) {
      setError(adminMessageForAssessmentError(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-bold text-heading">أسئلة الاختبار</h3>
        <Button
          type="button"
          size="sm"
          className="rounded-xl"
          disabled={busy || mode !== "closed"}
          onClick={openCreate}
        >
          <Plus className="h-3.5 w-3.5" aria-hidden />
          إضافة سؤال
        </Button>
      </div>

      {loading ? (
        <p className="flex items-center gap-2 text-xs text-muted-foreground">
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
          جارٍ تحميل الأسئلة…
        </p>
      ) : null}

      {error ? (
        <p className="rounded-lg border border-destructive/25 bg-destructive/5 px-2.5 py-1.5 text-xs text-destructive">
          {error}
        </p>
      ) : null}

      <ul className="space-y-2">
        {questions.map((q) => (
          <li
            key={q.id}
            className="flex flex-col gap-2 rounded-xl border border-border/70 bg-card p-3 sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="min-w-0">
              <p className="text-sm font-medium text-heading">
                {q.questionText}
              </p>
              <p className="mt-0.5 text-[0.6875rem] text-muted-foreground">
                {q.questionType === "TRUE_FALSE"
                  ? "صح / خطأ"
                  : "اختيار من متعدد"}{" "}
                · {q.points} نقطة · ترتيب {q.sortOrder}
                {q.isActive ? "" : " · معطّل"}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-8 rounded-lg text-xs"
                disabled={busy}
                onClick={() => openEdit(q)}
              >
                <Pencil className="h-3.5 w-3.5" />
                تعديل
              </Button>
              {q.isActive ? (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-8 rounded-lg text-xs text-amber-800 hover:bg-amber-50"
                  disabled={busy}
                  onClick={() => void softDeactivate(q.id)}
                >
                  تعطيل السؤال
                </Button>
              ) : null}
            </div>
          </li>
        ))}
        {!loading && questions.length === 0 ? (
          <li className="rounded-xl border border-dashed border-border/80 px-3 py-5 text-center text-xs text-muted-foreground">
            لا توجد أسئلة بعد. أضف السؤال الأول.
          </li>
        ) : null}
      </ul>

      {mode !== "closed" ? (
        <div className="space-y-3 rounded-2xl border border-primary/20 bg-primary/[0.03] p-4 ring-1 ring-primary/10">
          <h4 className="text-sm font-bold text-heading">
            {mode === "create" ? "إضافة سؤال" : "تعديل سؤال"}
          </h4>

          <div className="space-y-1.5">
            <Label htmlFor="q-text">نص السؤال</Label>
            <Textarea
              id="q-text"
              value={questionText}
              onChange={(e) => setQuestionText(e.target.value)}
              className="min-h-[80px] rounded-xl"
              disabled={busy}
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1.5">
              <Label htmlFor="q-type">نوع السؤال</Label>
              <select
                id="q-type"
                className="flex h-10 w-full rounded-xl border border-input bg-background px-3 text-sm"
                value={questionType}
                disabled={busy}
                onChange={(e) =>
                  onTypeChange(e.target.value as AssessmentQuestionTypeInput)
                }
              >
                <option value="MULTIPLE_CHOICE_SINGLE">اختيار من متعدد</option>
                <option value="TRUE_FALSE">صح / خطأ</option>
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="q-points">النقاط</Label>
              <Input
                id="q-points"
                type="number"
                min={1}
                max={100}
                value={points}
                disabled={busy}
                onChange={(e) => setPoints(Number(e.target.value))}
                className="rounded-xl"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="q-order">الترتيب</Label>
              <Input
                id="q-order"
                type="number"
                min={0}
                value={sortOrder}
                disabled={busy}
                onChange={(e) => setSortOrder(Number(e.target.value))}
                className="rounded-xl"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="q-expl">التفسير بعد الإجابة (اختياري)</Label>
            <Textarea
              id="q-expl"
              value={explanation}
              onChange={(e) => setExplanation(e.target.value)}
              className="min-h-[60px] rounded-xl"
              disabled={busy}
            />
          </div>

          <label className="flex items-center gap-2 text-xs text-heading">
            <input
              type="checkbox"
              checked={isActive}
              disabled={busy}
              onChange={(e) => setIsActive(e.target.checked)}
            />
            نشط
          </label>

          <AssessmentChoiceEditor
            choices={choices}
            lockedCount={questionType === "TRUE_FALSE"}
            disabled={busy}
            onChange={setChoices}
          />

          <div className="flex flex-wrap gap-2 pt-1">
            <Button
              type="button"
              size="sm"
              className="rounded-xl"
              disabled={busy}
              onClick={() => void saveQuestion()}
            >
              {busy ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : null}
              حفظ السؤال
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="rounded-xl"
              disabled={busy}
              onClick={closeEditor}
            >
              إلغاء
            </Button>
          </div>
        </div>
      ) : null}

      <AssessmentPreview
        title={assessmentTitle}
        description={assessmentDescription}
        questions={questions}
      />
    </div>
  );
}
