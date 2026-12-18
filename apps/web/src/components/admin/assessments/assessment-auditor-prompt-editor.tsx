"use client";

import {
  ASSESSMENT_AUDITOR_PROMPT_DESCRIPTION_AR,
  ASSESSMENT_AUDITOR_PROMPT_LABEL_AR,
} from "@studyhouse/shared";
import { Loader2, X } from "lucide-react";
import { useCallback, useEffect, useId, useState } from "react";

import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  adminMessageForAssessmentError,
  getAssessmentAuditorPrompt,
  getGeminiAssessmentSettings,
  updateAssessmentAuditorPrompt,
  updateGeminiAssessmentSettings,
} from "@/lib/admin-assessment-api";

export function AssessmentAuditorPromptEditor({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}): React.ReactElement | null {
  const titleId = useId();
  const [promptText, setPromptText] = useState("");
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [isDefault, setIsDefault] = useState(false);
  const [geminiEnabled, setGeminiEnabled] = useState(false);
  const [geminiEmergency, setGeminiEmergency] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const load = useCallback(async (): Promise<void> => {
    setLoading(true);
    setError(null);
    try {
      const [data, gemini] = await Promise.all([
        getAssessmentAuditorPrompt(),
        getGeminiAssessmentSettings().catch(() => null),
      ]);
      setPromptText(data.promptText);
      setIsDefault(data.isDefault);
      if (gemini) {
        setGeminiEnabled(gemini.enabled);
        setGeminiEmergency(gemini.emergencyDisabled);
      }
    } catch (e) {
      setError(adminMessageForAssessmentError(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (open) void load();
  }, [open, load]);

  async function save(): Promise<void> {
    if (promptText.trim().length < 20) {
      setError("نص البرومت قصير جداً.");
      return;
    }
    setSaving(true);
    setError(null);
    setSuccess(null);
    try {
      const data = await updateAssessmentAuditorPrompt({
        promptText: promptText.trim(),
      });
      setPromptText(data.promptText);
      setIsDefault(data.isDefault);
      await updateGeminiAssessmentSettings({
        enabled: geminiEnabled,
        emergencyDisabled: geminiEmergency,
      });
      setSuccess("تم حفظ برومت المدقق وإعدادات Gemini.");
    } catch (e) {
      setError(adminMessageForAssessmentError(e));
    } finally {
      setSaving(false);
    }
  }

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center bg-heading/40 p-4 backdrop-blur-[1px]"
      role="presentation"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        dir="rtl"
        className="w-full max-w-2xl rounded-2xl border border-border bg-card p-4 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id={titleId} className="font-bold text-heading">
              {ASSESSMENT_AUDITOR_PROMPT_LABEL_AR}
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
              {ASSESSMENT_AUDITOR_PROMPT_DESCRIPTION_AR}
            </p>
          </div>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="h-8 w-8 p-0"
            aria-label="إغلاق"
            onClick={onClose}
          >
            <X className="h-4 w-4" />
          </Button>
        </div>

        <div className="mt-4 space-y-2 rounded-xl border border-primary/20 bg-primary/[0.03] p-3">
          <p className="text-xs font-semibold text-heading">المدقق الذكي (Gemini)</p>
          <label className="flex items-center gap-2 text-xs text-heading">
            <input
              type="checkbox"
              checked={geminiEnabled}
              disabled={loading || saving}
              onChange={(e) => setGeminiEnabled(e.target.checked)}
            />
            تفعيل العلم العام لتقييم Gemini (معطل افتراضياً)
          </label>
          <label className="flex items-center gap-2 text-xs text-heading">
            <input
              type="checkbox"
              checked={geminiEmergency}
              disabled={loading || saving}
              onChange={(e) => setGeminiEmergency(e.target.checked)}
            />
            إيقاف طارئ فوري لكل التقييمات الذكية
          </label>
          <p className="text-[0.625rem] text-muted-foreground">
            يتطلب أيضاً GEMINI_ASSESSMENT_ENABLED ومفتاح GEMINI_API_KEY على الخادم،
            وتفعيل الخيار لكل اختبار على حدة.
          </p>
        </div>

        <div className="mt-4 space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <Label htmlFor="assessment-auditor-prompt">نص البرومت</Label>
            {isDefault ? (
              <span className="text-[0.625rem] text-muted-foreground">
                النص الافتراضي
              </span>
            ) : null}
          </div>
          <Textarea
            id="assessment-auditor-prompt"
            value={promptText}
            disabled={loading || saving}
            onChange={(e) => setPromptText(e.target.value)}
            className="min-h-[20rem] rounded-xl text-xs leading-relaxed"
          />
        </div>

        {error ? <p className="mt-2 text-xs text-destructive">{error}</p> : null}
        {success ? (
          <p className="mt-2 text-xs text-emerald-700">{success}</p>
        ) : null}

        <div className="mt-4 flex gap-2">
          <Button
            type="button"
            disabled={loading || saving}
            onClick={() => void save()}
          >
            {loading || saving ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : null}
            حفظ البرومت
          </Button>
          <Button type="button" variant="outline" onClick={onClose}>
            إلغاء
          </Button>
        </div>
      </div>
    </div>
  );
}
